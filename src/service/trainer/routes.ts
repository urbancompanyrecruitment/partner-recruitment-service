import type { FastifyInstance } from 'fastify';
import { ActorRole, changePasswordSchema, clearSession, issueSession } from '../../common/auth/index.js';
import { HTTP_STATUS } from '../../common/errors/constant.js';
import {
  FORGOT_PASSWORD_RATE_LIMIT,
  forgotPasswordSchema,
  PasswordResetAccountType,
  requestPasswordReset,
  RESET_PASSWORD_RATE_LIMIT,
  resetPassword,
  resetPasswordSchema,
} from '../passwordReset/index.js';
import { changeTrainerPassword, loginTrainer, toTrainerView } from './accounts.js';
import { TRAINER_LOGIN_RATE_LIMIT } from './constant.js';
import { requireTrainer } from './guard.js';
import { trainerLoginSchema } from './schema.js';

export const trainerRoutes = async (app: FastifyInstance): Promise<void> => {
  app.post('/trainer/auth/login', { config: { rateLimit: TRAINER_LOGIN_RATE_LIMIT } }, async (request, reply) => {
    const { trainer, sessionVersion } = await loginTrainer(trainerLoginSchema.parse(request.body), request.id);

    await issueSession(reply, { id: trainer.id, role: ActorRole.Trainer, name: trainer.name, email: trainer.email, sessionVersion });

    return trainer;
  });

  app.post('/trainer/auth/forgot-password', { config: { rateLimit: FORGOT_PASSWORD_RATE_LIMIT } }, async (request, reply) => {
    await requestPasswordReset(PasswordResetAccountType.Trainer, forgotPasswordSchema.parse(request.body).email, request.id);

    return reply.code(HTTP_STATUS.noContent).send();
  });

  app.post('/trainer/auth/reset-password', { config: { rateLimit: RESET_PASSWORD_RATE_LIMIT } }, async (request, reply) => {
    const { token, password } = resetPasswordSchema.parse(request.body);

    await resetPassword(PasswordResetAccountType.Trainer, token, password, request.id);

    clearSession(reply, ActorRole.Trainer);

    return reply.code(HTTP_STATUS.noContent).send();
  });

  app.post('/trainer/auth/logout', async (_request, reply) => {
    clearSession(reply, ActorRole.Trainer);

    return reply.code(HTTP_STATUS.noContent).send();
  });

  app.get('/trainer/auth/me', async (request, reply) => toTrainerView(await requireTrainer(request, reply)));

  app.post('/trainer/change-password', async (request, reply) => {
    await requireTrainer(request, reply);

    const sessionVersion = await changeTrainerPassword(request.actor.id, changePasswordSchema.parse(request.body), request.id);

    await issueSession(reply, { ...request.actor, sessionVersion });

    return reply.code(HTTP_STATUS.noContent).send();
  });
};
