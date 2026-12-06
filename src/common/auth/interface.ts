import type { z } from 'zod';
import type { changePasswordSchema } from './schema.js';

export enum ActorRole {
  Partner = 'partner',
  Admin = 'admin',
  Recruiter = 'recruiter',
  Trainer = 'trainer',
}

export interface Actor {
  id: string;
  role: ActorRole;
  name: string;
  email?: string;
  sessionVersion?: number;
}

export interface SessionClaims {
  sub: string;
  role: ActorRole;
  name: string;
  email?: string;
  ver?: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor;
  }
}

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export interface TemporaryPasswordResult {
  temporaryPassword: string;
}

export interface LoginFailure {
  failedCount: number;
  lockedUntil: Date | null;
}
