import type { Actor } from '../../common/auth/index.js';
import { pool, withTransaction, type DbConnection } from '../../common/db/index.js';
import { AppError, ErrorCode } from '../../common/errors/index.js';
import { lockKey, withCriticalSection } from '../../common/lock/index.js';
import { logger } from '../../common/logger.js';
import { todayIsoDate } from '../../common/time.js';
import { ActorType, AuditAction, AuditEntityType, recordAudit } from '../audit/index.js';
import { notifyPartner, PartnerNotificationType } from '../notification/index.js';
import { PartnerState, requirePartnerRow, writeHub, type PartnerRow, type TransitionActor } from '../partner/index.js';
import { CANDIDATE_UPDATE_ERROR, CANDIDATE_UPDATE_SUCCESS } from './constant.js';
import {
  CandidateUpdateOutcome,
  InactiveReason,
  StartDateChangeSource,
  StartDateDecision,
  StartDateNoticeOutcome,
  type CandidateChange,
  type CandidateChangeResult,
  type LockRow,
  type LockView,
  type PartnerPlacementView,
  type StartDateDecisionInput,
} from './interface.js';
import { findLatestLockForRecruiter, findLockById, findPlacedLockForPartner, updateLockStartDate, updateRequestedStartDate } from './repository.js';
import { isLive, toLockView } from './usecases.js';

interface EvaluatedChange {
  outcome: CandidateUpdateOutcome;
  hubName?: string;
  startDate?: string;
}

const isPlacement = (lock: LockRow): boolean => lock.inactive_reason === InactiveReason.Placed;

// One rule set for the profile page, the CSV and the candidate request: compare first, so untouched cells never fail.
const evaluateChange = (lock: LockRow | undefined, partner: PartnerRow, change: CandidateChange): EvaluatedChange => {
  if (!lock) return { outcome: CandidateUpdateOutcome.NotYourCandidate };

  const hubName = change.hubName !== undefined && change.hubName !== (partner.hub_name ?? '') ? change.hubName : undefined;
  const startDate = change.startDate !== undefined && change.startDate !== lock.start_date ? change.startDate : undefined;

  if (hubName === undefined && startDate === undefined) return { outcome: CandidateUpdateOutcome.Unchanged };

  if (partner.state === PartnerState.Joined) return { outcome: CandidateUpdateOutcome.AlreadyJoined };

  if (hubName !== undefined && !isPlacement(lock) && !isLive(lock)) return { outcome: CandidateUpdateOutcome.LockEnded };

  if (startDate !== undefined && (!isPlacement(lock) || partner.state !== PartnerState.Placed)) return { outcome: CandidateUpdateOutcome.NotPlaced };

  if (startDate !== undefined && startDate < todayIsoDate()) return { outcome: CandidateUpdateOutcome.DateInPast };

  return { outcome: CandidateUpdateOutcome.Updated, hubName, startDate };
};

const writeStartDate = async (
  connection: DbConnection,
  lock: LockRow,
  startDate: string,
  actor: TransitionActor,
  source: StartDateChangeSource,
  requestId: string,
): Promise<void> => {
  const updated = await updateLockStartDate(connection, lock.id, startDate);

  if (updated.affectedRows !== 1) throw new AppError(ErrorCode.StartDateNotEditable, { partnerId: lock.partner_id });

  await notifyPartner(connection, lock.partner_id, PartnerNotificationType.StartDate, {
    startDate,
    outcome: source === StartDateChangeSource.CandidateRequest ? StartDateNoticeOutcome.RequestAccepted : StartDateNoticeOutcome.Changed,
  });

  await recordAudit(connection, {
    ...actor,
    action: AuditAction.StartDateChanged,
    entityType: AuditEntityType.Lock,
    entityId: lock.id,
    data: { partnerId: lock.partner_id, from: lock.start_date, to: startDate, source, closedRequest: lock.requested_start_date },
    requestId,
  });
};

export const updateCandidate = (
  partnerId: string,
  recruiterId: string,
  change: CandidateChange,
  source: StartDateChangeSource,
  requestId: string,
): Promise<CandidateChangeResult> =>
  withCriticalSection([lockKey.partner(partnerId)], async connection => {
    const lock = await findLatestLockForRecruiter(connection, partnerId, recruiterId);
    const partner = await requirePartnerRow(connection, partnerId);
    const evaluated = evaluateChange(lock, partner, change);

    logger.info({ method: 'updateCandidate', partnerId, key_1: 'outcome', key_1_value: evaluated.outcome, key_2: 'source', key_2_value: source });

    if (!lock || evaluated.outcome !== CandidateUpdateOutcome.Updated) return { outcome: evaluated.outcome };

    const actor = { actorType: ActorType.Recruiter, actorId: recruiterId };

    await withTransaction(connection, async () => {
      if (evaluated.hubName !== undefined) await writeHub(connection, partner, evaluated.hubName, actor, requestId);

      if (evaluated.startDate !== undefined) await writeStartDate(connection, lock, evaluated.startDate, actor, source, requestId);
    });

    return { outcome: evaluated.outcome, previousStartDate: lock.start_date ?? undefined, startDate: evaluated.startDate };
  });

export const changeCandidate = async (partnerId: string, recruiter: Actor, change: CandidateChange, requestId: string): Promise<CandidateChangeResult> => {
  const result = await updateCandidate(partnerId, recruiter.id, change, StartDateChangeSource.Dashboard, requestId);

  if (!CANDIDATE_UPDATE_SUCCESS.includes(result.outcome)) {
    throw new AppError(CANDIDATE_UPDATE_ERROR[result.outcome] ?? ErrorCode.InvalidTransition, { partnerId });
  }

  return result;
};

const requireOpenRequest = (lock: LockRow | undefined, partner: PartnerRow, requestedStartDate: string): LockRow => {
  if (!lock) throw new AppError(ErrorCode.NotLockOwner, { partnerId: partner.id });

  if (!isPlacement(lock)) throw new AppError(ErrorCode.StartDateNotEditable, { partnerId: partner.id });

  if (partner.state === PartnerState.Joined) throw new AppError(ErrorCode.CandidateJoined, { partnerId: partner.id });

  if (lock.requested_start_date !== requestedStartDate) throw new AppError(ErrorCode.StartDateRequestChanged, { partnerId: partner.id });

  return lock;
};

const rejectStartDateRequest = (
  connection: DbConnection,
  lock: LockRow,
  requestedStartDate: string,
  actor: TransitionActor,
  requestId: string,
): Promise<void> =>
  withTransaction(connection, async () => {
    await updateRequestedStartDate(connection, lock.id, null);

    await notifyPartner(connection, lock.partner_id, PartnerNotificationType.StartDate, {
      startDate: lock.start_date ?? '',
      requestedStartDate,
      outcome: StartDateNoticeOutcome.RequestRejected,
    });

    await recordAudit(connection, {
      ...actor,
      action: AuditAction.StartDateRequestRejected,
      entityType: AuditEntityType.Lock,
      entityId: lock.id,
      data: { partnerId: lock.partner_id, requestedStartDate },
      requestId,
    });
  });

export const decideStartDateRequest = (
  partnerId: string,
  recruiter: Actor,
  input: StartDateDecisionInput,
  requestId: string,
): Promise<LockView> =>
  withCriticalSection([lockKey.partner(partnerId)], async connection => {
    const partner = await requirePartnerRow(connection, partnerId);
    const lock = requireOpenRequest(await findLatestLockForRecruiter(connection, partnerId, recruiter.id), partner, input.requestedStartDate);
    const actor = { actorType: ActorType.Recruiter, actorId: recruiter.id };

    logger.info({ method: 'decideStartDateRequest', partnerId, key_1: 'decision', key_1_value: input.decision, key_2: 'requested', key_2_value: input.requestedStartDate });

    if (input.decision === StartDateDecision.Accept) {
      if (input.requestedStartDate < todayIsoDate()) throw new AppError(ErrorCode.InvalidStartDate, { partnerId });

      await withTransaction(connection, () =>
        writeStartDate(connection, lock, input.requestedStartDate, actor, StartDateChangeSource.CandidateRequest, requestId),
      );
    } else {
      await rejectStartDateRequest(connection, lock, input.requestedStartDate, actor, requestId);
    }

    return toLockView((await findLockById(connection, lock.id)) ?? lock);
  });

const toPlacementView = (lock: LockRow | undefined, partner: PartnerRow): PartnerPlacementView | null =>
  lock?.start_date
    ? {
        startDate: lock.start_date,
        aggregatorName: lock.employer_name ?? '',
        requestedStartDate: lock.requested_start_date ?? undefined,
        canRequestChange: partner.state === PartnerState.Placed,
      }
    : null;

export const getPartnerPlacement = async (partnerId: string): Promise<{ placement: PartnerPlacementView | null }> => {
  const partner = await requirePartnerRow(pool, partnerId);

  return { placement: toPlacementView(await findPlacedLockForPartner(pool, partnerId), partner) };
};

export const requestStartDateChange = (partnerId: string, startDate: string, requestId: string): Promise<{ placement: PartnerPlacementView | null }> =>
  withCriticalSection([lockKey.partner(partnerId)], async connection => {
    const partner = await requirePartnerRow(connection, partnerId);
    const lock = await findPlacedLockForPartner(connection, partnerId);

    if (!lock || partner.state !== PartnerState.Placed) throw new AppError(ErrorCode.StartDateNotEditable, { partnerId });

    if (startDate < todayIsoDate()) throw new AppError(ErrorCode.InvalidStartDate, { partnerId });

    if (startDate === lock.start_date) throw new AppError(ErrorCode.StartDateUnchanged, { partnerId });

    await withTransaction(connection, async () => {
      await updateRequestedStartDate(connection, lock.id, startDate);

      await recordAudit(connection, {
        action: AuditAction.StartDateChangeRequested,
        actorType: ActorType.Partner,
        actorId: partnerId,
        entityType: AuditEntityType.Lock,
        entityId: lock.id,
        data: { partnerId, currentStartDate: lock.start_date, requestedStartDate: startDate, replaced: lock.requested_start_date },
        requestId,
      });
    });

    logger.info({ method: 'requestStartDateChange', partnerId, key_1: 'requested', key_1_value: startDate });

    return { placement: toPlacementView(await findLockById(connection, lock.id), partner) };
  });
