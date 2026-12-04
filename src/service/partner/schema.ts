import { z } from 'zod';
import {
  COUNTRY_MAX_LENGTH,
  MAX_PARTNER_AGE,
  MIN_PARTNER_AGE,
  NAME_MAX_LENGTH,
  NAME_PART_MAX_LENGTH,
  NAME_SEPARATOR,
  WHITESPACE_RUN,
} from './constant.js';
import { CookingFrequency, PartnerCountry } from './interface.js';

const optionalText = (maxLength: number) =>
  z.preprocess(value => (typeof value === 'string' && value.trim() ? value.trim() : undefined), z.string().max(maxLength).optional());

const namePartSchema = z
  .string()
  .trim()
  .min(1)
  .max(NAME_PART_MAX_LENGTH)
  .transform(value => value.replace(WHITESPACE_RUN, NAME_SEPARATOR));

export const recruiterPartnerSchema = z.object({
  firstName: namePartSchema,
  lastName: namePartSchema,
  primaryPhone: z.string().trim().min(1),
  singaporePhone: optionalText(32),
  country: z.enum(PartnerCountry),
  city: z.string().trim().min(1).max(NAME_MAX_LENGTH),
  nationality: z.string().trim().min(1).max(COUNTRY_MAX_LENGTH),
  age: z.number().int().min(MIN_PARTNER_AGE).max(MAX_PARTNER_AGE),
  comfortableWithDogs: z.boolean(),
  deepCleaningExperience: z.boolean(),
  cookingFrequency: z.enum(CookingFrequency),
  consent: z.literal(true),
  interviewCity: optionalText(COUNTRY_MAX_LENGTH),
  slotId: optionalText(COUNTRY_MAX_LENGTH),
});

// Self sign-up: one free-text answer to "How did you hear about this job?", kept in referrer_name.
export const signUpSchema = recruiterPartnerSchema.extend({
  referrer: z.string().trim().min(1).max(NAME_MAX_LENGTH),
});

export const loginSchema = z.object({
  primaryPhone: z.string().trim().min(1),
  fullName: z
    .string()
    .trim()
    .min(1)
    .max(NAME_MAX_LENGTH)
    .transform(value => value.replace(WHITESPACE_RUN, NAME_SEPARATOR)),
});

export const rescheduleSchema = z.object({
  interviewCity: z.string().trim().min(1),
  slotId: z.string().trim().min(1),
});
