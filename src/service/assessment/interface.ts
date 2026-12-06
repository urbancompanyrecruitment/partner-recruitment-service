import type { z } from 'zod';
import type { PartnerRow, PartnerView } from '../partner/index.js';
import type { assignTrainerSchema, candidateFiltersSchema, noteSchema, recordAssessmentSchema } from './schema.js';

export enum AssessmentStage {
  L1 = 'l1',
  L2 = 'l2',
  L3 = 'l3',
}

export enum AssessmentResult {
  Passed = 'passed',
  Failed = 'failed',
}

// Where a candidate is in the trainer flow; derived from the partner state and the recorded stages, never stored.
export enum CandidateProgress {
  AwaitingL1 = 'awaiting_l1',
  AwaitingL2 = 'awaiting_l2',
  AwaitingL3 = 'awaiting_l3',
  AwaitingVerification = 'awaiting_verification',
  Verified = 'verified',
  Failed = 'failed',
}

export type CandidateFiltersInput = z.infer<typeof candidateFiltersSchema>;

export type RecordAssessmentInput = z.infer<typeof recordAssessmentSchema>;

export type NoteInput = z.infer<typeof noteSchema>;

export type AssignTrainerInput = z.infer<typeof assignTrainerSchema>;

export interface AssessmentRow {
  id: string;
  partner_id: string;
  stage: AssessmentStage;
  result: AssessmentResult;
  trainer_id: string;
  comments: string | null;
  assessed_at: string;
}

export interface NoteRow {
  id: number;
  partner_id: string;
  trainer_id: string;
  body: string;
  created_at: string;
}

export interface NewAssessment {
  id: string;
  partnerId: string;
  stage: AssessmentStage;
  result: AssessmentResult;
  trainerId: string;
  comments?: string;
}

export interface TrainerRef {
  id: string;
  name: string;
}

export interface AssessmentView {
  stage: AssessmentStage;
  result: AssessmentResult;
  trainer: TrainerRef;
  comments?: string;
  assessedAt: string;
}

export interface NoteView {
  id: number;
  trainer: TrainerRef;
  body: string;
  createdAt: string;
}

export interface CandidateView extends PartnerView {
  assignedTrainer?: TrainerRef;
  verifiedByTrainer?: TrainerRef;
  verifiedByUpload: boolean;
  assessments: AssessmentView[];
  progress: CandidateProgress;
}

export interface CandidateProfile extends CandidateView {
  notes: NoteView[];
}

export interface TrackedCandidate {
  row: PartnerRow;
  candidate: CandidateView;
}

export interface CandidateRowFilters {
  country?: string;
  from?: string;
  to?: string;
  cityKey?: string;
  trainerId?: string;
  q?: string;
}
