import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { Sidebar } from "@/components/layout/sidebar";
import { tradeByCode } from "@/lib/engine/trades";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireUser();
  const data = await withUser(s.userId, async (tx) => {
    const [u] = await tx<{ company_name: string | null }[]>`select company_name from users where id = ${s.userId}`;
    const [n] = await tx<{ c: number }[]>`select count(*)::int c from notifications where read_at is null`;
    const [st] = await tx<{ trade_code: string }[]>`select trade_code from user_settings`;
    return { company: u?.company_name ?? null, unread: n.c, trade: tradeByCode(st?.trade_code ?? "electricite").name };
  });
  return (
    <div className="min-h-screen">
      <Sidebar email={s.email} company={data.company} unread={data.unread} trade={data.trade} />
      <main className="lg:pl-60">
        <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
