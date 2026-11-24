import "server-only";
import { newId, run } from "./db";

export function logActivity(a: {
  workspaceId: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
}) {
  run(
    `INSERT INTO activity_log (id, workspace_id, actor_id, action, entity_type, entity_id, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    a.workspaceId,
    a.actorId,
    a.action,
    a.entityType,
    a.entityId ?? null,
    a.summary,
  );
}
