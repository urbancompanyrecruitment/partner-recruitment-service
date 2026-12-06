import type { z } from 'zod';
import type { PartnerCountry } from '../partner/interface.js';
import type { createTrainerSchema, trainerLoginSchema } from './schema.js';

export enum TrainerStatus {
  Active = 'active',
  Suspended = 'suspended',
}

export type TrainerLoginInput = z.infer<typeof trainerLoginSchema>;

export type CreateTrainerInput = z.infer<typeof createTrainerSchema>;

export interface TrainerRow {
  id: string;
  email: string;
  full_name: string;
  country: PartnerCountry;
  password_hash: string;
  status: TrainerStatus;
  failed_login_count: number;
  login_locked_until: string | null;
  last_login_at: string | null;
  session_version: number;
  created_by_admin_id: string;
  created_at: string;
  updated_at: string;
}

export interface TrainerView {
  id: string;
  name: string;
  email: string;
  country: PartnerCountry;
  status: TrainerStatus;
  active: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export interface NewTrainer {
  id: string;
  email: string;
  name: string;
  country: PartnerCountry;
  passwordHash: string;
  createdByAdminId: string;
}

export interface SignedInTrainer {
  trainer: TrainerView;
  sessionVersion: number;
}

export interface CreatedTrainer {
  trainer: TrainerView;
  temporaryPassword: string;
}
