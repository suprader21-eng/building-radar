"use client";
/**
 * Graphiques du tableau de bord (Recharts).
 * Palette validée (dataviz validate_palette, fond #181b20) : série 1 bleu #338ced, série 2 orange #e76624.
 * Séries uniques en bleu sans légende (le titre nomme la série) ; barres fines arrondies côté données.
 */
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const SERIES = ["#338ced", "#e76624"];
const AXIS = { stroke: "var(--muted)", fontSize: 11, tickLine: false, axisLine: false } as const;
const tooltipStyle = {
  contentStyle: { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--fg)" },
  labelStyle: { color: "var(--fg)", fontWeight: 600 },
  itemStyle: { color: "var(--fg)" },
  cursor: { fill: "var(--surface-2)", opacity: 0.6 },
};

const monthLabel = (m: string) => {
  const [y, mo] = m.split("-");
  return new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
};

export function MonthlyStacked({ data, keys, height = 220 }: { data: Record<string, string | number>[]; keys: { key: string; label: string }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="25%">
        <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
        <XAxis dataKey="month" tickFormatter={monthLabel} {...AXIS} minTickGap={16} />
        <YAxis allowDecimals={false} {...AXIS} />
        <Tooltip {...tooltipStyle} labelFormatter={(l) => monthLabel(String(l))} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted)" }} />
        {keys.map((k, i) => (
          <Bar key={k.key} dataKey={k.key} name={k.label} stackId="a" fill={SERIES[i]} stroke="var(--surface)" strokeWidth={1}
            radius={i === keys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} maxBarSize={22} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function MonthlyBars({ data, label }: { data: { month: string; value: number }[]; label: string }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="25%">
        <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
        <XAxis dataKey="month" tickFormatter={monthLabel} {...AXIS} minTickGap={16} />
        <YAxis allowDecimals={false} {...AXIS} />
        <Tooltip {...tooltipStyle} labelFormatter={(l) => monthLabel(String(l))} />
        <Bar dataKey="value" name={label} fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Barres horizontales (magnitude par catégorie) — une seule teinte, valeurs lisibles au survol et en tableau. */
export function HorizontalBars({ data, label, height }: { data: { name: string; value: number }[]; label: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height ?? Math.max(160, data.length * 30 + 20)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }} barCategoryGap="30%">
        <CartesianGrid horizontal={false} stroke="var(--border)" strokeOpacity={0.5} />
        <XAxis type="number" allowDecimals={false} {...AXIS} />
        <YAxis type="category" dataKey="name" width={150} {...AXIS} tick={{ fill: "var(--fg)", fontSize: 11 }} />
        <Tooltip {...tooltipStyle} />
        <Bar dataKey="value" name={label} fill={SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}
