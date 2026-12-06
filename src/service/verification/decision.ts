import type { DbConnection } from '../../common/db/index.js';
import { lockForRegistrar } from '../lock/index.js';
import { notifyPartner, PartnerNotificationType } from '../notification/index.js';
import {
  DecisionSource,
  PartnerState,
  TRANSITION_REASON,
  transitionPartner,
  updateVerificationDecision,
  type PartnerRow,
  type TransitionActor,
  type VerificationDecision,
} from '../partner/index.js';

// Both run on the caller's connection, inside the caller's partner lock and transaction; they never open their own.
export const verifyPartner = async (
  connection: DbConnection,
  partner: PartnerRow,
  actor: TransitionActor,
  decision: VerificationDecision,
  requestId: string,
): Promise<void> => {
  const reason = decision.source === DecisionSource.Import ? TRANSITION_REASON.verifiedUpload : TRANSITION_REASON.verifiedByTrainer;

  await transitionPartner(connection, partner, PartnerState.Verified, actor, reason, requestId);

  await updateVerificationDecision(connection, partner.id, decision, true);

  await notifyPartner(connection, partner.id, PartnerNotificationType.Verified);

  await lockForRegistrar(connection, partner, actor, requestId);
};

export const failPartner = async (
  connection: DbConnection,
  partner: PartnerRow,
  actor: TransitionActor,
  decision: VerificationDecision,
  requestId: string,
): Promise<void> => {
  const reason = decision.source === DecisionSource.Import ? TRANSITION_REASON.verificationFailedUpload : TRANSITION_REASON.assessmentFailed;

  await transitionPartner(connection, partner, PartnerState.VerificationFailed, actor, reason, requestId);

  await updateVerificationDecision(connection, partner.id, decision, false);
};
