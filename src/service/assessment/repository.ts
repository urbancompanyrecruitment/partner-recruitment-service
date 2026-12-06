import { execute, query, type ExecuteResult, type Queryable } from '../../common/db/index.js';
import { PARTNER_SELECT, SEARCH_WILDCARD, type PartnerRow, type SqlClause } from '../partner/index.js';
import type { AssessmentRow, CandidateRowFilters, NewAssessment, NoteRow } from './interface.js';

const clause = (sql: string, ...params: unknown[]): SqlClause => ({ sql, params });

const filterClauses = (filters: CandidateRowFilters): SqlClause[] =>
  [
    filters.country ? clause('p.current_country = ?', filters.country) : undefined,
    filters.from ? clause('b.starts_at::date >= ?::date', filters.from) : undefined,
    filters.to ? clause('b.starts_at::date <= ?::date', filters.to) : undefined,
    filters.cityKey ? clause('b.city_key = ?', filters.cityKey) : undefined,
    filters.trainerId ? clause('p.assigned_trainer_id = ?', filters.trainerId) : undefined,
    filters.q ? clause('p.full_name ILIKE ?', `${SEARCH_WILDCARD}${filters.q}${SEARCH_WILDCARD}`) : undefined,
  ].filter((item): item is SqlClause => Boolean(item));

export const listCandidateRows = (db: Queryable, filters: CandidateRowFilters): Promise<PartnerRow[]> => {
  const clauses = filterClauses(filters);
  const where = clauses.length ? ` WHERE ${clauses.map(item => item.sql).join(' AND ')}` : '';

  return query<PartnerRow>(
    db,
    `${PARTNER_SELECT}${where} ORDER BY b.starts_at ASC NULLS LAST, p.created_at DESC`,
    clauses.flatMap(item => item.params),
  );
};

export const listAssessmentRows = (db: Queryable, partnerIds: string[]): Promise<AssessmentRow[]> =>
  partnerIds.length
    ? query<AssessmentRow>(db, 'SELECT * FROM partner_assessments WHERE partner_id = ANY(?) ORDER BY assessed_at ASC', [partnerIds])
    : Promise.resolve([]);

export const insertAssessment = (db: Queryable, assessment: NewAssessment): Promise<ExecuteResult> =>
  execute(
    db,
    `INSERT INTO partner_assessments (id, partner_id, stage, result, trainer_id, comments, assessed_at)
     VALUES (?, ?, ?, ?, ?, ?, LOCALTIMESTAMP(3))`,
    [assessment.id, assessment.partnerId, assessment.stage, assessment.result, assessment.trainerId, assessment.comments ?? null],
  );

export const listNoteRows = (db: Queryable, partnerId: string): Promise<NoteRow[]> =>
  query<NoteRow>(db, 'SELECT * FROM partner_notes WHERE partner_id = ? ORDER BY created_at DESC, id DESC', [partnerId]);

export const insertNote = (db: Queryable, partnerId: string, trainerId: string, body: string): Promise<ExecuteResult> =>
  execute(db, 'INSERT INTO partner_notes (partner_id, trainer_id, body, created_at) VALUES (?, ?, ?, LOCALTIMESTAMP(3))', [
    partnerId,
    trainerId,
    body,
  ]);
