import type { z } from 'zod';
import type { PartnerView, TransitionActor } from '../partner/interface.js';
import type { assignRecruiterSchema, candidateUpdatesSchema, placementSchema, startDateDecisionSchema } from './schema.js';

export enum LockState {
  Active = 'active',
  Inactive = 'inactive',
}

export enum InactiveReason {
  Expired = 'expired',
  Placed = 'placed',
  Released = 'released',
}

export enum LockOrigin {
  Recruiter = 'recruiter',
  Registration = 'registration',
  Admin = 'admin',
}

export enum StartDateDecision {
  Accept = 'accept',
  Reject = 'reject',
}

export enum StartDateChangeSource {
  Dashboard = 'dashboard',
  Csv = 'csv',
  CandidateRequest = 'candidate_request',
}

export enum StartDateNoticeOutcome {
  Changed = 'changed',
  RequestAccepted = 'request_accepted',
  RequestRejected = 'request_rejected',
}

export enum CandidateUpdateOutcome {
  Updated = 'updated',
  Unchanged = 'unchanged',
  InvalidCandidateId = 'invalid_candidate_id',
  DuplicateInFile = 'duplicate_in_file',
  NotYourCandidate = 'not_your_candidate',
  LockEnded = 'lock_ended',
  InvalidDate = 'invalid_date',
  DateInPast = 'date_in_past',
  NotPlaced = 'not_placed',
  AlreadyJoined = 'already_joined',
  HubTooLong = 'hub_too_long',
}

export type PlacementInput = z.infer<typeof placementSchema>;

export type StartDateDecisionInput = z.infer<typeof startDateDecisionSchema>;

export type CandidateUpdatesInput = z.infer<typeof candidateUpdatesSchema>;

export type AssignRecruiterInput = z.infer<typeof assignRecruiterSchema>;

export interface LockRow {
  id: string;
  partner_id: string;
  locked_by: string;
  origin: LockOrigin;
  assigned_by_admin_id: string | null;
  locked_at: string;
  lock_release_at: string | null;
  state: LockState;
  inactive_reason: InactiveReason | null;
  inactive_at: string | null;
  employer_name: string | null;
  aggregator_id: string | null;
  start_date: string | null;
  requested_start_date: string | null;
  placement_recorded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HeldLockRow extends LockRow {
  locked_by_email: string;
}

export interface AdminLockRow extends LockRow {
  partner_name: string;
  recruiter_name: string;
  recruiter_company: string;
}

export interface LockView {
  id: string;
  partnerId: string;
  recruiterId: string;
  origin: LockOrigin;
  lockedAt: string;
  lockReleaseAt?: string;
  state: LockState;
  inactiveReason?: InactiveReason;
  inactiveAt?: string;
  employerName?: string;
  aggregatorId?: string;
  startDate?: string;
  requestedStartDate?: string;
  placementRecordedAt?: string;
}

export interface AdminLockView extends LockView {
  partnerName: string;
  recruiterName: string;
  recruiterCompany: string;
}

export interface LockedPartner {
  lock: LockView;
  partner: PartnerView;
}

export interface AvailablePartnerFilters {
  country?: string;
}

export interface LockRequest {
  partnerId: string;
  recruiterId: string;
  origin: LockOrigin;
  expires: boolean;
  actor: TransitionActor;
}

export interface NewLock {
  id: string;
  partnerId: string;
  recruiterId: string;
  origin: LockOrigin;
  assignedByAdminId?: string;
  lockedAt: Date;
  lockReleaseAt: Date | null;
}

export interface NewPlacement {
  lockId: string;
  aggregatorId: string;
  employerName: string;
  startDate: string;
}

export interface RecruiterLockStatsRow {
  locked_by: string;
  locks_acquired: number;
  placements_submitted: number;
}

export interface RecruiterLockStats {
  recruiterId: string;
  locksAcquired: number;
  placementsSubmitted: number;
}

export interface ExpiredLocksResult {
  deactivated: number;
}

export interface CandidateChange {
  startDate?: string;
  hubName?: string;
}

export interface CandidateChangeResult {
  outcome: CandidateUpdateOutcome;
  previousStartDate?: string;
  startDate?: string;
}

export interface CandidateUpdateRowView {
  rowNumber: number;
  candidateId: string;
  orientationDate: string;
  hubName: string;
  outcome: CandidateUpdateOutcome;
  previousOrientationDate?: string;
  newOrientationDate?: string;
}

export interface CandidateUpdateImportResult {
  fileName: string;
  counts: { rows: number; updated: number; unchanged: number; errors: number };
  rows: CandidateUpdateRowView[];
}

export interface PartnerPlacementView {
  startDate: string;
  aggregatorName: string;
  requestedStartDate?: string;
  canRequestChange: boolean;
}
