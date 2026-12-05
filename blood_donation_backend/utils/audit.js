import { getPool } from "../config/db.js";

export async function writeAuditEvent({
  actorId = null,
  action,
  entityType,
  entityId = null,
  details = null,
}) {
  if (!action || !entityType) throw new Error("Audit action and entity type are required.");
  await getPool().query(
    `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      actorId,
      action,
      entityType,
      entityId,
      details ? JSON.stringify(details) : "{}",
    ],
  );
}
