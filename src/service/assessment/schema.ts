import { z } from 'zod';
import { isIsoDate } from '../../common/time.js';
import { COMMENTS_MAX_LENGTH, NOTE_MAX_LENGTH } from './constant.js';
import { AssessmentResult, AssessmentStage, CandidateProgress } from './interface.js';

const isoDateSchema = z.string().refine(isIsoDate, 'Use YYYY-MM-DD');

export const candidateFiltersSchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  cityKey: z.string().trim().min(1).optional(),
  trainerId: z.string().uuid().optional(),
  progress: z.enum(CandidateProgress).optional(),
  q: z.string().trim().min(1).optional(),
});

export const candidateParamsSchema = z.object({ partnerId: z.string().uuid() });

export const recordAssessmentSchema = z.object({
  stage: z.enum(AssessmentStage),
  result: z.enum(AssessmentResult),
  comments: z.preprocess(
    value => (typeof value === 'string' && value.trim() ? value.trim() : undefined),
    z.string().max(COMMENTS_MAX_LENGTH).optional(),
  ),
});

export const noteSchema = z.object({ body: z.string().trim().min(1).max(NOTE_MAX_LENGTH) });

export const assignTrainerSchema = z.object({ trainerId: z.string().uuid().nullable() });
