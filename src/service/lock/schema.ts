import { z } from 'zod';
import { isIsoDate } from '../../common/time.js';
import { HUB_NAME_MAX_LENGTH } from '../partner/index.js';
import { CANDIDATE_UPDATE_CELL_MAX_LENGTH, CANDIDATE_UPDATE_FILE_NAME_MAX_LENGTH, CANDIDATE_UPDATE_MAX_ROWS } from './constant.js';
import { StartDateDecision } from './interface.js';

const isoDateSchema = z.string().trim().refine(isIsoDate, { message: 'Use YYYY-MM-DD' });

export const placementSchema = z.object({
  aggregatorId: z.string().uuid(),
  startDate: isoDateSchema,
});

export const startDateSchema = z.object({ startDate: isoDateSchema });

export const hubSchema = z.object({ hubName: z.string().trim().min(1).max(HUB_NAME_MAX_LENGTH) });

export const startDateDecisionSchema = z.object({
  decision: z.enum(StartDateDecision),
  requestedStartDate: isoDateSchema,
});

export const candidateUpdatesSchema = z.object({
  fileName: z.string().trim().min(1).max(CANDIDATE_UPDATE_FILE_NAME_MAX_LENGTH),
  rows: z
    .array(
      z.object({
        candidateId: z.string().trim().max(CANDIDATE_UPDATE_CELL_MAX_LENGTH),
        orientationDate: z.string().trim().max(CANDIDATE_UPDATE_CELL_MAX_LENGTH),
        hubName: z.string().trim().max(CANDIDATE_UPDATE_CELL_MAX_LENGTH),
      }),
    )
    .min(1)
    .max(CANDIDATE_UPDATE_MAX_ROWS),
});

export const assignRecruiterSchema = z.object({ recruiterId: z.string().uuid() });
