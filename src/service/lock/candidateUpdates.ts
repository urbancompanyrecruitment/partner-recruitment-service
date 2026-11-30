import type { Actor } from '../../common/auth/index.js';
import { logger } from '../../common/logger.js';
import { parseDateCell } from '../../common/time.js';
import { HUB_NAME_MAX_LENGTH } from '../partner/index.js';
import {
  CandidateUpdateOutcome,
  StartDateChangeSource,
  type CandidateChange,
  type CandidateUpdateImportResult,
  type CandidateUpdateRowView,
  type CandidateUpdatesInput,
} from './interface.js';
import { updateCandidate } from './startDate.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type CandidateUpdateRow = CandidateUpdatesInput['rows'][number];

// Shape checks only; ownership, state and date rules live in updateCandidate so the CSV and the profile page cannot drift.
const toChange = (row: CandidateUpdateRow): CandidateChange | CandidateUpdateOutcome => {
  if (row.hubName.length > HUB_NAME_MAX_LENGTH) return CandidateUpdateOutcome.HubTooLong;

  if (!row.orientationDate) return { hubName: row.hubName || undefined };

  const startDate = parseDateCell(row.orientationDate);

  return startDate ? { startDate, hubName: row.hubName || undefined } : CandidateUpdateOutcome.InvalidDate;
};

const processRow = async (rows: CandidateUpdateRow[], index: number, recruiter: Actor, requestId: string): Promise<CandidateUpdateRowView> => {
  const row = rows[index];
  const view = { rowNumber: index + 1, candidateId: row.candidateId, orientationDate: row.orientationDate, hubName: row.hubName };

  if (!UUID_PATTERN.test(row.candidateId)) return { ...view, outcome: CandidateUpdateOutcome.InvalidCandidateId };

  if (rows.findIndex(item => item.candidateId.toLowerCase() === row.candidateId.toLowerCase()) !== index) {
    return { ...view, outcome: CandidateUpdateOutcome.DuplicateInFile };
  }

  const change = toChange(row);

  if (typeof change === 'string') return { ...view, outcome: change };

  const result = await updateCandidate(row.candidateId.toLowerCase(), recruiter.id, change, StartDateChangeSource.Csv, requestId);

  return {
    ...view,
    outcome: result.outcome,
    previousOrientationDate: result.startDate ? result.previousStartDate : undefined,
    newOrientationDate: result.startDate,
  };
};

export const importCandidateUpdates = async (input: CandidateUpdatesInput, recruiter: Actor, requestId: string): Promise<CandidateUpdateImportResult> => {
  const rows = await input.rows.reduce<Promise<CandidateUpdateRowView[]>>(
    (chain, _row, index) => chain.then(async done => [...done, await processRow(input.rows, index, recruiter, requestId)]),
    Promise.resolve([]),
  );
  const updated = rows.filter(row => row.outcome === CandidateUpdateOutcome.Updated).length;
  const unchanged = rows.filter(row => row.outcome === CandidateUpdateOutcome.Unchanged).length;

  logger.info({
    method: 'importCandidateUpdates',
    key_1: 'rows',
    key_1_value: String(rows.length),
    key_2: 'updated',
    key_2_value: String(updated),
    key_3: 'recruiter_id',
    key_3_value: recruiter.id,
  });

  return { fileName: input.fileName, counts: { rows: rows.length, updated, unchanged, errors: rows.length - updated - unchanged }, rows };
};
