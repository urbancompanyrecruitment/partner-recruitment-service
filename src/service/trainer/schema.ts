import { z } from 'zod';
import { PartnerCountry } from '../partner/interface.js';
import { EMAIL_MAX_LENGTH, NAME_MAX_LENGTH } from './constant.js';
import { TrainerStatus } from './interface.js';

const emailSchema = z.string().trim().toLowerCase().email().max(EMAIL_MAX_LENGTH);

export const trainerLoginSchema = z.object({ email: emailSchema, password: z.string().min(1) });

export const createTrainerSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(1).max(NAME_MAX_LENGTH),
  country: z.enum(PartnerCountry),
});

export const trainerStatusSchema = z.object({ status: z.enum(TrainerStatus) });

export const trainerParamsSchema = z.object({ trainerId: z.string().uuid() });
