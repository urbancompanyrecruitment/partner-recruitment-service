import { AssessmentStage, CandidateProgress } from './interface.js';

export const ASSESSMENT_STAGES: AssessmentStage[] = [AssessmentStage.L1, AssessmentStage.L2, AssessmentStage.L3];

export const PROGRESS_AWAITING_STAGE: Record<AssessmentStage, CandidateProgress> = {
  [AssessmentStage.L1]: CandidateProgress.AwaitingL1,
  [AssessmentStage.L2]: CandidateProgress.AwaitingL2,
  [AssessmentStage.L3]: CandidateProgress.AwaitingL3,
};

export const STAGE_LABEL: Record<AssessmentStage, string> = {
  [AssessmentStage.L1]: 'L1 English',
  [AssessmentStage.L2]: 'L2 Cleaning',
  [AssessmentStage.L3]: 'L3 MCQ',
};

export const COMMENTS_MAX_LENGTH = 1000;

export const NOTE_MAX_LENGTH = 2000;

export const TRACKER_FILE_NAME = 'candidate-tracker.csv';

export const TRACKER_TIME_FORMAT = 'YYYY-MM-DD HH:mm';

export const TRACKER_CSV_HEADERS = [
  'Candidate ID',
  'Name',
  'Country',
  'Interview centre',
  'Interview date',
  'Interview time',
  'Assigned trainer',
  ...ASSESSMENT_STAGES.flatMap(stage => [STAGE_LABEL[stage], `${STAGE_LABEL[stage]} trainer`, `${STAGE_LABEL[stage]} date`, `${STAGE_LABEL[stage]} comments`]),
  'Progress',
  'Verified by',
  'Verified at',
];

export const VERIFIED_BY_UPLOAD_LABEL = 'Admin upload';
