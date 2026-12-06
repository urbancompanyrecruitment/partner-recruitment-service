import type { FastifyInstance } from 'fastify';
import { CSV_CONTENT_TYPE } from '../admin/constant.js';
import { requireTrainer } from '../trainer/guard.js';
import { TRACKER_FILE_NAME } from './constant.js';
import { candidateFiltersSchema, candidateParamsSchema, noteSchema, recordAssessmentSchema } from './schema.js';
import { addNote, confirmVerified, exportTrainerCandidates, getTrainerCandidate, listTrainerCandidates, recordAssessment } from './usecases.js';

export const trainerCandidateRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get('/trainer/candidates', async (request, reply) => {
    const trainer = await requireTrainer(request, reply);

    return listTrainerCandidates(trainer, candidateFiltersSchema.parse(request.query));
  });

  app.get('/trainer/candidates.csv', async (request, reply) => {
    const trainer = await requireTrainer(request, reply);
    const csv = await exportTrainerCandidates(trainer, candidateFiltersSchema.parse(request.query), request.id);

    return reply.header('content-type', CSV_CONTENT_TYPE).header('content-disposition', `attachment; filename="${TRACKER_FILE_NAME}"`).send(csv);
  });

  app.get('/trainer/candidates/:partnerId', async (request, reply) => {
    const trainer = await requireTrainer(request, reply);
    const { partnerId } = candidateParamsSchema.parse(request.params);

    return getTrainerCandidate(trainer, partnerId, request.id);
  });

  app.post('/trainer/candidates/:partnerId/assessments', async (request, reply) => {
    const trainer = await requireTrainer(request, reply);
    const { partnerId } = candidateParamsSchema.parse(request.params);

    return recordAssessment(trainer, partnerId, recordAssessmentSchema.parse(request.body), request.id);
  });

  app.post('/trainer/candidates/:partnerId/verify', async (request, reply) => {
    const trainer = await requireTrainer(request, reply);
    const { partnerId } = candidateParamsSchema.parse(request.params);

    return confirmVerified(trainer, partnerId, request.id);
  });

  app.post('/trainer/candidates/:partnerId/notes', async (request, reply) => {
    const trainer = await requireTrainer(request, reply);
    const { partnerId } = candidateParamsSchema.parse(request.params);

    return addNote(trainer, partnerId, noteSchema.parse(request.body), request.id);
  });
};
