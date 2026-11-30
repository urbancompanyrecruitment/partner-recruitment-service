import type { FastifyInstance } from 'fastify';
import { ActorRole, requireSession } from '../../common/auth/index.js';
import { startDateSchema } from './schema.js';
import { getPartnerPlacement, requestStartDateChange } from './startDate.js';

export const lockPartnerRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get('/partner/placement', async request => {
    const actor = await requireSession(request, ActorRole.Partner);

    return getPartnerPlacement(actor.id);
  });

  app.post('/partner/placement/start-date-request', async request => {
    const actor = await requireSession(request, ActorRole.Partner);

    return requestStartDateChange(actor.id, startDateSchema.parse(request.body).startDate, request.id);
  });
};
