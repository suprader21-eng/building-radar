import { z } from "zod";
import { route, body } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";

const schema = z.object({
  title: z.string().trim().min(1).max(500),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
  remindAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const POST = route<{ id: string }>(async ({ req, userId, params }) => {
  const t = await body(req, schema);
  return withUser(userId, async (tx) => {
    const [row] = await tx`insert into crm_tasks (user_id, opportunity_id, title, due_date, remind_at)
      values (${userId}, ${params.id}, ${t.title}, ${t.dueDate ?? null}, ${t.remindAt ?? null}) returning *`;
    await audit(tx, userId, "task.create", { title: t.title }, { entityType: "task", entityId: row.id, opportunityId: params.id });
    return row;
  });
});
