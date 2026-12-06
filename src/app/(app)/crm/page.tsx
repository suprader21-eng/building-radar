import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { PageHeader } from "@/components/ui/states";
import { StatCard } from "@/components/stat-card";
import { Euro, ListTodo, Trophy, Send } from "lucide-react";
import { Kanban, type KanbanCard } from "./kanban";
import { TaskList } from "./task-list";

export const metadata = { title: "CRM — Building Radar" };

export default async function CrmPage() {
  const s = await requireUser();
  const d = await withUser(s.userId, async (tx) => {
    const cards = await tx<KanbanCard[]>`
      select * from (
        select o.id, o.title, o.score, o.priority, o.status, o.quote_amount::float8 quote_amount, o.tags, p.city, o.updated_at::text,
               row_number() over (partition by o.status order by o.pinned desc, o.score desc, o.updated_at desc) rn,
               count(*) over (partition by o.status)::int total
          from opportunities o join properties p on p.id = o.property_id where not o.is_cancelled
      ) x where rn <= 40`;
    const tasks = await tx<{ id: string; title: string; due_date: string | null; status: string; opportunity_id: string | null; opp_title: string | null }[]>`
      select t.id, t.title, t.due_date::text, t.status, t.opportunity_id, o.title opp_title from crm_tasks t left join opportunities o on o.id = t.opportunity_id
       where t.status = 'todo' order by t.due_date nulls last limit 30`;
    const [k] = await tx<{ quotes: number; quote_sum: number; won: number; won_sum: number }[]>`
      select count(*) filter (where status = 'quote_sent')::int quotes, coalesce(sum(quote_amount) filter (where status = 'quote_sent'), 0)::float8 quote_sum,
             count(*) filter (where status = 'won')::int won, coalesce(sum(quote_amount) filter (where status = 'won'), 0)::float8 won_sum from opportunities`;
    return { cards, tasks, k };
  });
  return (
    <>
      <PageHeader title="CRM" description="Glissez une carte pour changer son statut. La colonne « Nouveau » affiche les 40 meilleures opportunités non traitées." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Devis envoyés" value={d.k.quotes} icon={Send} />
        <StatCard label="Montant en attente (€ HT)" value={d.k.quote_sum} icon={Euro} />
        <StatCard label="Chantiers gagnés" value={d.k.won} icon={Trophy} accent />
        <StatCard label="Tâches à faire" value={d.tasks.length} icon={ListTodo} />
      </div>
      <TaskList tasks={[...d.tasks]} />
      <Kanban cards={[...d.cards]} />
    </>
  );
}
