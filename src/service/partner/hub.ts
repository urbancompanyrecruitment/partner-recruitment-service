import type { DbConnection } from '../../common/db/index.js';
import { AuditAction, AuditEntityType, recordAudit } from '../audit/index.js';
import type { PartnerRow, TransitionActor } from './interface.js';
import { updateHub } from './repository.js';

export const writeHub = async (
  connection: DbConnection,
  partner: PartnerRow,
  hubName: string,
  actor: TransitionActor,
  requestId: string,
): Promise<void> => {
  await updateHub(connection, partner.id, hubName);

  await recordAudit(connection, {
    action: AuditAction.HubUpdated,
    actorType: actor.actorType,
    actorId: actor.actorId,
    entityType: AuditEntityType.Partner,
    entityId: partner.id,
    data: { from: partner.hub_name, to: hubName },
    requestId,
  });
};
