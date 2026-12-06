import { execute, query, queryOne, type ExecuteResult, type Queryable } from '../../common/db/index.js';
import type { NewTrainer, TrainerRow, TrainerStatus } from './interface.js';

export const findTrainerByEmail = (db: Queryable, email: string): Promise<TrainerRow | undefined> =>
  queryOne<TrainerRow>(db, 'SELECT * FROM trainers WHERE email = ?', [email]);

export const findTrainerById = (db: Queryable, id: string): Promise<TrainerRow | undefined> =>
  queryOne<TrainerRow>(db, 'SELECT * FROM trainers WHERE id = ?', [id]);

export const listTrainerRows = (db: Queryable): Promise<TrainerRow[]> =>
  query<TrainerRow>(db, 'SELECT * FROM trainers ORDER BY country ASC, full_name ASC');

export const insertTrainer = (db: Queryable, trainer: NewTrainer): Promise<ExecuteResult> =>
  execute(
    db,
    `INSERT INTO trainers (id, email, full_name, country, password_hash, created_by_admin_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, LOCALTIMESTAMP(3), LOCALTIMESTAMP(3))`,
    [trainer.id, trainer.email, trainer.name, trainer.country, trainer.passwordHash, trainer.createdByAdminId],
  );

// A suspended trainer's open sessions and reset links stop working at once.
export const updateTrainerStatus = (db: Queryable, id: string, status: TrainerStatus): Promise<ExecuteResult> =>
  execute(db, 'UPDATE trainers SET status = ?, session_version = session_version + 1, updated_at = LOCALTIMESTAMP(3) WHERE id = ?', [
    status,
    id,
  ]);

export const updateTrainerPasswordHash = (db: Queryable, id: string, passwordHash: string): Promise<ExecuteResult> =>
  execute(
    db,
    `UPDATE trainers
     SET password_hash = ?, failed_login_count = 0, login_locked_until = NULL, session_version = session_version + 1, updated_at = LOCALTIMESTAMP(3)
     WHERE id = ?`,
    [passwordHash, id],
  );

export const updateTrainerLoginFailure = (db: Queryable, id: string, failedCount: number, lockedUntil: Date | null): Promise<ExecuteResult> =>
  execute(db, 'UPDATE trainers SET failed_login_count = ?, login_locked_until = ?, updated_at = LOCALTIMESTAMP(3) WHERE id = ?', [
    failedCount,
    lockedUntil,
    id,
  ]);

export const updateTrainerLoginSuccess = (db: Queryable, id: string): Promise<ExecuteResult> =>
  execute(
    db,
    'UPDATE trainers SET failed_login_count = 0, login_locked_until = NULL, last_login_at = LOCALTIMESTAMP(3), updated_at = LOCALTIMESTAMP(3) WHERE id = ?',
    [id],
  );
