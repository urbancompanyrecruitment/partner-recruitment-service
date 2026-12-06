import type { FastifyReply, FastifyRequest } from 'fastify';
import { ActorRole, clearSession, isSessionRevoked, requireSession } from '../../common/auth/index.js';
import { pool } from '../../common/db/index.js';
import { AppError, ErrorCode } from '../../common/errors/index.js';
import { TrainerStatus, type TrainerRow } from './interface.js';
import { findTrainerById } from './repository.js';

export const requireTrainer = async (request: FastifyRequest, reply: FastifyReply): Promise<TrainerRow> => {
  const actor = await requireSession(request, ActorRole.Trainer);
  const trainer = await findTrainerById(pool, actor.id);

  if (!trainer || isSessionRevoked(actor, trainer.session_version)) {
    clearSession(reply, ActorRole.Trainer);

    throw new AppError(ErrorCode.Unauthorized);
  }

  if (trainer.status !== TrainerStatus.Active) {
    clearSession(reply, ActorRole.Trainer);

    throw new AppError(ErrorCode.TrainerSuspended);
  }

  request.actor = { ...actor, name: trainer.full_name, email: trainer.email };

  return trainer;
};
