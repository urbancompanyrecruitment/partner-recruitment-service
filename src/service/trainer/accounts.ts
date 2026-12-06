import { randomUUID } from 'node:crypto';
import type { ChangePasswordInput, TemporaryPasswordResult } from '../../common/auth/index.js';
import { assertNotLocked, nextLoginFailure } from '../../common/auth/lockout.js';
import { generateTemporaryPassword, hashPassword, verifyPassword } from '../../common/crypto/password.js';
import { pool, withTransaction, type Queryable } from '../../common/db/index.js';
import { AppError, ErrorCode } from '../../common/errors/index.js';
import { lockKey, withCriticalSection } from '../../common/lock/index.js';
import { logger } from '../../common/logger.js';
import { toIsoDateTime, toOptionalIsoDateTime } from '../../common/time.js';
import { ActorType, AuditAction, AuditEntityType, recordAudit } from '../audit/index.js';
import { PasswordResetAccountType } from '../passwordReset/interface.js';
import { voidResetLinks } from '../passwordReset/repository.js';
import {
  TrainerStatus,
  type CreatedTrainer,
  type CreateTrainerInput,
  type SignedInTrainer,
  type TrainerLoginInput,
  type TrainerRow,
  type TrainerView,
} from './interface.js';
import {
  findTrainerByEmail,
  findTrainerById,
  insertTrainer,
  listTrainerRows,
  updateTrainerLoginFailure,
  updateTrainerLoginSuccess,
  updateTrainerPasswordHash,
  updateTrainerStatus,
} from './repository.js';

export const toTrainerView = (row: TrainerRow): TrainerView => ({
  id: row.id,
  name: row.full_name,
  email: row.email,
  country: row.country,
  status: row.status,
  active: row.status === TrainerStatus.Active,
  lastLoginAt: toOptionalIsoDateTime(row.last_login_at),
  createdAt: toIsoDateTime(row.created_at),
});

export const requireTrainerRow = async (db: Queryable, trainerId: string): Promise<TrainerRow> => {
  const trainer = await findTrainerById(db, trainerId);

  if (!trainer) throw new AppError(ErrorCode.NotFound, { trainerId });

  return trainer;
};

export const loginTrainer = async (input: TrainerLoginInput, requestId: string): Promise<SignedInTrainer> => {
  const known = await findTrainerByEmail(pool, input.email);

  if (!known) throw new AppError(ErrorCode.InvalidCredentials);

  return withCriticalSection([lockKey.trainer(known.id)], async connection => {
    const trainer = await requireTrainerRow(connection, known.id);

    assertNotLocked(trainer.login_locked_until);

    const matches = await verifyPassword(trainer.password_hash, input.password);

    if (!matches) {
      const failure = nextLoginFailure(trainer.failed_login_count);

      await updateTrainerLoginFailure(connection, trainer.id, failure.failedCount, failure.lockedUntil);

      throw new AppError(ErrorCode.InvalidCredentials);
    }

    if (trainer.status !== TrainerStatus.Active) throw new AppError(ErrorCode.TrainerSuspended);

    await updateTrainerLoginSuccess(connection, trainer.id);

    await recordAudit(connection, {
      action: AuditAction.TrainerLoggedIn,
      actorType: ActorType.Trainer,
      actorId: trainer.id,
      entityType: AuditEntityType.Trainer,
      entityId: trainer.id,
      requestId,
    });

    return { trainer: toTrainerView(trainer), sessionVersion: trainer.session_version };
  });
};

export const listTrainers = async (): Promise<TrainerView[]> => (await listTrainerRows(pool)).map(toTrainerView);

export const createTrainer = async (input: CreateTrainerInput, adminId: string, requestId: string): Promise<CreatedTrainer> => {
  const existing = await findTrainerByEmail(pool, input.email);

  if (existing) throw new AppError(ErrorCode.EmailAlreadyRegistered);

  const temporaryPassword = generateTemporaryPassword();
  const id = randomUUID();

  await insertTrainer(pool, {
    id,
    email: input.email,
    name: input.name,
    country: input.country,
    passwordHash: await hashPassword(temporaryPassword),
    createdByAdminId: adminId,
  });

  await recordAudit(pool, {
    action: AuditAction.TrainerCreated,
    actorType: ActorType.Admin,
    actorId: adminId,
    entityType: AuditEntityType.Trainer,
    entityId: id,
    data: { country: input.country },
    requestId,
  });

  logger.info({ method: 'createTrainer', key_1: 'trainer_id', key_1_value: id, key_2: 'created_by', key_2_value: adminId, key_3: 'country', key_3_value: input.country });

  return { trainer: toTrainerView(await requireTrainerRow(pool, id)), temporaryPassword };
};

export const setTrainerStatus = (trainerId: string, status: TrainerStatus, adminId: string, requestId: string): Promise<TrainerView> =>
  withCriticalSection([lockKey.trainer(trainerId)], async connection => {
    const trainer = await requireTrainerRow(connection, trainerId);

    if (trainer.status === status) return toTrainerView(trainer);

    await withTransaction(connection, async () => {
      await updateTrainerStatus(connection, trainerId, status);

      await voidResetLinks(connection, PasswordResetAccountType.Trainer, trainerId);
    });

    await recordAudit(connection, {
      action: AuditAction.TrainerStatusChanged,
      actorType: ActorType.Admin,
      actorId: adminId,
      entityType: AuditEntityType.Trainer,
      entityId: trainerId,
      data: { from: trainer.status, to: status },
      requestId,
    });

    logger.info({ method: 'setTrainerStatus', key_1: 'trainer_id', key_1_value: trainerId, key_2: 'status', key_2_value: status });

    return toTrainerView(await requireTrainerRow(connection, trainerId));
  });

export const resetTrainerPassword = (trainerId: string, adminId: string, requestId: string): Promise<TemporaryPasswordResult> =>
  withCriticalSection([lockKey.trainer(trainerId)], async connection => {
    await requireTrainerRow(connection, trainerId);

    const temporaryPassword = generateTemporaryPassword();

    await withTransaction(connection, async () => {
      await updateTrainerPasswordHash(connection, trainerId, await hashPassword(temporaryPassword));

      await voidResetLinks(connection, PasswordResetAccountType.Trainer, trainerId);
    });

    await recordAudit(connection, {
      action: AuditAction.TrainerPasswordReset,
      actorType: ActorType.Admin,
      actorId: adminId,
      entityType: AuditEntityType.Trainer,
      entityId: trainerId,
      requestId,
    });

    return { temporaryPassword };
  });

export const changeTrainerPassword = (trainerId: string, input: ChangePasswordInput, requestId: string): Promise<number> =>
  withCriticalSection([lockKey.trainer(trainerId)], async connection => {
    const trainer = await requireTrainerRow(connection, trainerId);
    const matches = await verifyPassword(trainer.password_hash, input.currentPassword);

    if (!matches) throw new AppError(ErrorCode.CurrentPasswordIncorrect);

    await withTransaction(connection, async () => {
      await updateTrainerPasswordHash(connection, trainerId, await hashPassword(input.newPassword));

      await voidResetLinks(connection, PasswordResetAccountType.Trainer, trainerId);
    });

    await recordAudit(connection, {
      action: AuditAction.TrainerPasswordChanged,
      actorType: ActorType.Trainer,
      actorId: trainerId,
      entityType: AuditEntityType.Trainer,
      entityId: trainerId,
      requestId,
    });

    return (await requireTrainerRow(connection, trainerId)).session_version;
  });
