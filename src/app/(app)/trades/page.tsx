import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { TRADES, tradeByCode, type ScoringOverrides } from "@/lib/engine/trades";
import { PageHeader } from "@/components/ui/states";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { WeightsEditor } from "./weights-editor";

export const metadata = { title: "Métiers — Building Radar" };

export default async function TradesPage() {
  const s = await requireUser();
  const [st] = await withUser(s.userId, (tx) => tx<{ trade_code: string; scoring_overrides: ScoringOverrides }[]>`select trade_code, scoring_overrides from user_settings`);
  const trade = tradeByCode(st?.trade_code ?? "electricite");
  return (
    <>
      <PageHeader title="Métiers et scoring" description="Le moteur détecte des signaux indépendants du métier ; chaque métier les pondère à sa façon. Ajouter un métier ne nécessite aucune modification du moteur." />
      <div className="mb-6 flex flex-wrap gap-2">
        {TRADES.map((t) => <Badge key={t.code} className={t.code === trade.code ? "border-accent text-fg" : t.enabled ? "text-fg" : ""}>{t.name}{t.enabled ? "" : " · bientôt"}</Badge>)}
      </div>
      <Card className="p-5">
        <h2 className="font-semibold">{trade.name} — pondérations</h2>
        <p className="mt-1 text-xs text-muted">{trade.description}</p>
        <WeightsEditor
          factors={Object.entries(trade.factors).map(([code, f]) => ({ code, label: f.label, points: f.points }))}
          minScore={trade.minScore}
          ratios={trade.ratios}
          overrides={st?.scoring_overrides ?? {}}
        />
      </Card>
    </>
  );
}
