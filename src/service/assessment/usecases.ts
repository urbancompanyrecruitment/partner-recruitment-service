import { randomUUID } from 'node:crypto';
import { toCsv } from '../../common/csv.js';
import { pool, withTransaction, type Queryable } from '../../common/db/index.js';
import { AppError, ErrorCode } from '../../common/errors/index.js';
import { lockKey, withCriticalSection } from '../../common/lock/index.js';
import { logger } from '../../common/logger.js';
import { dayjs, toIsoDateTime } from '../../common/time.js';
import { ActorType, AuditAction, AuditEntityType, recordAudit } from '../audit/index.js';
import { DEFAULT_SLOT_TIME_ZONE, INTERVIEW_CENTRES, SLOT_DATE_FORMAT, SLOT_TIME_FORMAT } from '../interview/index.js';
import {
  approveLead,
  DecisionSource,
  listPartners,
  PartnerState,
  requirePartnerRow,
  toPartnerView,
  updateAssignedTrainer,
  VERIFIED_STATES,
  type PartnerListFilters,
  type PartnerRow,
} from '../partner/index.js';
import { TrainerStatus, type TrainerRow } from '../trainer/interface.js';
import { findTrainerById, listTrainerRows } from '../trainer/repository.js';
import { failPartner, verifyPartner } from '../verification/index.js';
import {
  ASSESSMENT_STAGES,
  PROGRESS_AWAITING_STAGE,
  TRACKER_CSV_HEADERS,
  TRACKER_TIME_FORMAT,
  VERIFIED_BY_UPLOAD_LABEL,
} from './constant.js';
import {
  AssessmentResult,
  CandidateProgress,
  type AssessmentRow,
  type AssessmentView,
  type CandidateFiltersInput,
  type CandidateProfile,
  type CandidateView,
  type NoteInput,
  type NoteView,
  type RecordAssessmentInput,
  type TrackedCandidate,
  type TrainerRef,
} from './interface.js';
import { insertAssessment, insertNote, listAssessmentRows, listCandidateRows, listNoteRows } from './repository.js';

const toTrainerRef = (trainers: Map<string, TrainerRow>, trainerId: string | null): TrainerRef | undefined => {
  const trainer = trainerId ? trainers.get(trainerId) : undefined;

  return trainer ? { id: trainer.id, name: trainer.full_name } : undefined;
};

const loadTrainers = async (db: Queryable): Promise<Map<string, TrainerRow>> =>
  new Map((await listTrainerRows(db)).map(trainer => [trainer.id, trainer]));

const isPassed = (assessments: AssessmentRow[], stage: string): boolean =>
  assessments.some(assessment => assessment.stage === stage && assessment.result === AssessmentResult.Passed);

export const deriveProgress = (partner: PartnerRow, assessments: AssessmentRow[]): CandidateProgress => {
  if (partner.state === PartnerState.VerificationFailed) return CandidateProgress.Failed;

  if (VERIFIED_STATES.includes(partner.state)) return CandidateProgress.Verified;

  const nextStage = ASSESSMENT_STAGES.find(stage => !isPassed(assessments, stage));

  return nextStage ? PROGRESS_AWAITING_STAGE[nextStage] : CandidateProgress.AwaitingVerification;
};

const toAssessmentView = (row: AssessmentRow, trainers: Map<string, TrainerRow>): AssessmentView => ({
  stage: row.stage,
  result: row.result,
  trainer: toTrainerRef(trainers, row.trainer_id) ?? { id: row.trainer_id, name: '' },
  comments: row.comments ?? undefined,
  assessedAt: toIsoDateTime(row.assessed_at),
});

const toCandidateViews = async (db: Queryable, rows: PartnerRow[], withContactDetails: boolean): Promise<CandidateView[]> => {
  const trainers = await loadTrainers(db);
  const assessments = await listAssessmentRows(
    db,
    rows.map(row => row.id),
  );

  const assessmentsByPartner = assessments.reduce(
    (byPartner, assessment) => byPartner.set(assessment.partner_id, [...(byPartner.get(assessment.partner_id) ?? []), assessment]),
    new Map<string, AssessmentRow[]>(),
  );

  return rows.map(row => {
    const own = assessmentsByPartner.get(row.id) ?? [];
    // failPartner also stamps the deciding trainer / import, so "verified by" is only shown once the partner is verified.
    const isVerified = Boolean(row.verified_at);

    return {
      ...toPartnerView(row, withContactDetails),
      assignedTrainer: toTrainerRef(trainers, row.assigned_trainer_id),
      verifiedByTrainer: isVerified ? toTrainerRef(trainers, row.verified_by_trainer_id) : undefined,
      verifiedByUpload: isVerified && Boolean(row.verification_import_id),
      assessments: own.map(assessment => toAssessmentView(assessment, trainers)),
      progress: deriveProgress(row, own),
    };
  });
};

// A trainer works only with candidates of their own area; anyone else's candidate reads as not found.
const requireAreaPartner = async (db: Queryable, trainer: TrainerRow, partnerId: string): Promise<PartnerRow> => {
  const partner = await requirePartnerRow(db, partnerId);

  if (partner.current_country !== trainer.country) throw new AppError(ErrorCode.NotFound, { partnerId });

  return partner;
};

const requireAssignedSignedUp = (partner: PartnerRow, trainer: TrainerRow): void => {
  if (partner.assigned_trainer_id !== trainer.id) throw new AppError(ErrorCode.NotAssignedTrainer);

  if (partner.state !== PartnerState.SignedUp) throw new AppError(ErrorCode.InvalidTransition, { from: partner.state });
};

const trainerActor = (trainer: TrainerRow) => ({ actorType: ActorType.Trainer, actorId: trainer.id });

const listTrainerCandidateRows = async (trainer: TrainerRow, filters: CandidateFiltersInput): Promise<TrackedCandidate[]> => {
  const { progress, ...rowFilters } = filters;
  const rows = await listCandidateRows(pool, { ...rowFilters, country: trainer.country });
  const candidates = await toCandidateViews(pool, rows, false);
  const tracked = rows.map((row, index) => ({ row, candidate: candidates[index] }));

  return progress ? tracked.filter(({ candidate }) => candidate.progress === progress) : tracked;
};

export const listTrainerCandidates = async (trainer: TrainerRow, filters: CandidateFiltersInput): Promise<CandidateView[]> =>
  (await listTrainerCandidateRows(trainer, filters)).map(({ candidate }) => candidate);

const formatInCentreTime = (isoDateTime: string, cityKey: string | undefined): string =>
  dayjs(isoDateTime)
    .tz(INTERVIEW_CENTRES.find(centre => centre.key === cityKey)?.timeZone ?? DEFAULT_SLOT_TIME_ZONE)
    .format(TRACKER_TIME_FORMAT);

const toTrackerRow = ({ row, candidate }: TrackedCandidate): unknown[] => {
  const cityKey = row.booking_city_key ?? undefined;
  // booking_starts_at is the centre's wall-clock time, so it is formatted as is.
  const slotStart = row.booking_starts_at ? dayjs(row.booking_starts_at) : undefined;

  return [
    candidate.id,
    candidate.name,
    candidate.country,
    INTERVIEW_CENTRES.find(centre => centre.key === cityKey)?.name ?? '',
    slotStart?.format(SLOT_DATE_FORMAT) ?? '',
    slotStart?.format(SLOT_TIME_FORMAT) ?? '',
    candidate.assignedTrainer?.name ?? '',
    ...ASSESSMENT_STAGES.flatMap(stage => {
      const assessment = candidate.assessments.find(item => item.stage === stage);

      return assessment
        ? [assessment.result, assessment.trainer.name, formatInCentreTime(assessment.assessedAt, cityKey), assessment.comments ?? '']
        : ['', '', '', ''];
    }),
    candidate.progress,
    candidate.verifiedByTrainer?.name ?? (candidate.verifiedByUpload ? VERIFIED_BY_UPLOAD_LABEL : ''),
    candidate.verifiedAt ? formatInCentreTime(candidate.verifiedAt, cityKey) : '',
  ];
};

export const exportTrainerCandidates = async (trainer: TrainerRow, filters: CandidateFiltersInput, requestId: string): Promise<string> => {
  const candidates = await listTrainerCandidateRows(trainer, filters);

  await recordAudit(pool, {
    ...trainerActor(trainer),
    action: AuditAction.PartnersExported,
    entityType: AuditEntityType.Partner,
    entityId: 'export',
    data: { filters, count: candidates.length },
    requestId,
  });

  return toCsv([TRACKER_CSV_HEADERS, ...candidates.map(toTrackerRow)]);
};

const listNotes = async (db: Queryable, partnerId: string): Promise<NoteView[]> => {
  const trainers = await loadTrainers(db);

  return (await listNoteRows(db, partnerId)).map(note => ({
    id: note.id,
    trainer: toTrainerRef(trainers, note.trainer_id) ?? { id: note.trainer_id, name: '' },
    body: note.body,
    createdAt: toIsoDateTime(note.created_at),
  }));
};

// Phones are decrypted only on the audited profile read; the write endpoints return the profile without them.
const toProfile = async (db: Queryable, partner: PartnerRow, withContactDetails: boolean): Promise<CandidateProfile> => {
  const [candidate] = await toCandidateViews(db, [partner], withContactDetails);

  return { ...candidate, notes: await listNotes(db, partner.id) };
};

export const getTrainerCandidate = async (trainer: TrainerRow, partnerId: string, requestId: string): Promise<CandidateProfile> => {
  const partner = await requireAreaPartner(pool, trainer, partnerId);

  await recordAudit(pool, {
    ...trainerActor(trainer),
    action: AuditAction.PhoneRevealed,
    entityType: AuditEntityType.Partner,
    entityId: partnerId,
    requestId,
  });

  return toProfile(pool, partner, true);
};

// Stages go L1 → L2 → L3, each recorded once by the assigned trainer; a failed stage ends the application (verification_failed).
export const recordAssessment = (
  trainer: TrainerRow,
  partnerId: string,
  input: RecordAssessmentInput,
  requestId: string,
): Promise<CandidateProfile> =>
  withCriticalSection([lockKey.partner(partnerId)], async connection => {
    const partner = await requireAreaPartner(connection, trainer, partnerId);

    requireAssignedSignedUp(partner, trainer);

    const assessments = await listAssessmentRows(connection, [partnerId]);

    if (assessments.some(assessment => assessment.stage === input.stage)) throw new AppError(ErrorCode.AssessmentAlreadyRecorded);

    const previousStage = ASSESSMENT_STAGES[ASSESSMENT_STAGES.indexOf(input.stage) - 1];

    if (previousStage && !isPassed(assessments, previousStage)) throw new AppError(ErrorCode.AssessmentOutOfOrder, { previousStage });

    await withTransaction(connection, async () => {
      await insertAssessment(connection, { id: randomUUID(), partnerId, trainerId: trainer.id, ...input });

      await recordAudit(connection, {
        ...trainerActor(trainer),
        action: AuditAction.AssessmentRecorded,
        entityType: AuditEntityType.Partner,
        entityId: partnerId,
        data: { stage: input.stage, result: input.result },
        requestId,
      });

      if (input.result === AssessmentResult.Failed) {
        await failPartner(connection, partner, trainerActor(trainer), { source: DecisionSource.Trainer, trainerId: trainer.id }, requestId);
      }
    });

    logger.info({
      method: 'recordAssessment',
      partnerId,
      key_1: 'trainer_id',
      key_1_value: trainer.id,
      key_2: 'stage',
      key_2_value: input.stage,
      key_3: 'result',
      key_3_value: input.result,
    });

    return toProfile(connection, await requirePartnerRow(connection, partnerId), false);
  });

export const confirmVerified = (trainer: TrainerRow, partnerId: string, requestId: string): Promise<CandidateProfile> =>
  withCriticalSection([lockKey.partner(partnerId)], async connection => {
    const partner = await requireAreaPartner(connection, trainer, partnerId);

    requireAssignedSignedUp(partner, trainer);

    const assessments = await listAssessmentRows(connection, [partnerId]);

    if (!ASSESSMENT_STAGES.every(stage => isPassed(assessments, stage))) throw new AppError(ErrorCode.AssessmentsIncomplete);

    const actor = trainerActor(trainer);

    await withTransaction(connection, async () => {
      await approveLead(connection, partner, actor, requestId);

      await verifyPartner(connection, partner, actor, { source: DecisionSource.Trainer, trainerId: trainer.id }, requestId);
    });

    logger.info({ method: 'confirmVerified', partnerId, key_1: 'trainer_id', key_1_value: trainer.id });

    return toProfile(connection, await requirePartnerRow(connection, partnerId), false);
  });

export const addNote = async (trainer: TrainerRow, partnerId: string, input: NoteInput, requestId: string): Promise<NoteView[]> => {
  await requireAreaPartner(pool, trainer, partnerId);

  await insertNote(pool, partnerId, trainer.id, input.body);

  await recordAudit(pool, {
    ...trainerActor(trainer),
    action: AuditAction.NoteAdded,
    entityType: AuditEntityType.Partner,
    entityId: partnerId,
    requestId,
  });

  return listNotes(pool, partnerId);
};

export const listAdminCandidates = async (filters: PartnerListFilters): Promise<CandidateView[]> =>
  toCandidateViews(pool, await listPartners(pool, filters), true);

export const getAdminCandidateNotes = async (partnerId: string): Promise<NoteView[]> => {
  await requirePartnerRow(pool, partnerId);

  return listNotes(pool, partnerId);
};

// The business team assigns one trainer per candidate, from the candidate's own area, while the candidate is still being assessed.
export const assignTrainer = (partnerId: string, trainerId: string | null, adminId: string, requestId: string): Promise<CandidateView> =>
  withCriticalSection([lockKey.partner(partnerId)], async connection => {
    const partner = await requirePartnerRow(connection, partnerId);

    if (partner.state !== PartnerState.SignedUp) throw new AppError(ErrorCode.InvalidTransition, { from: partner.state, change: 'trainer' });

    if (trainerId) {
      const trainer = await findTrainerById(connection, trainerId);

      if (!trainer) throw new AppError(ErrorCode.NotFound, { trainerId });

      if (trainer.status !== TrainerStatus.Active) throw new AppError(ErrorCode.TrainerNotActive, { trainerId });

      if (trainer.country !== partner.current_country) throw new AppError(ErrorCode.TrainerAreaMismatch);
    }

    await updateAssignedTrainer(connection, partnerId, trainerId);

    await recordAudit(connection, {
      action: AuditAction.TrainerAssigned,
      actorType: ActorType.Admin,
      actorId: adminId,
      entityType: AuditEntityType.Partner,
      entityId: partnerId,
      data: { from: partner.assigned_trainer_id, to: trainerId },
      requestId,
    });

    logger.info({ method: 'assignTrainer', partnerId, key_1: 'trainer_id', key_1_value: trainerId ?? 'none', key_2: 'admin_id', key_2_value: adminId });

    const [candidate] = await toCandidateViews(connection, [await requirePartnerRow(connection, partnerId)], true);

    return candidate;
  });
