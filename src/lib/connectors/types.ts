/**
 * Contrat d'un connecteur de source de données.
 * Pour ajouter une source : créer un module qui implémente `Connector`, l'ajouter
 * au registre (registry.ts) et documenter la source dans catalog.ts.
 */
export interface CommuneRef {
  code: string;
  name: string;
  depCode: string;
}

export type LogLevel = "info" | "warn" | "error";

export interface SyncContext {
  communes: CommuneRef[];
  /** Fenêtre d'analyse des autorisations d'urbanisme (mois). */
  permitsLookbackMonths: number;
  /** Fenêtre d'analyse des ventes DVF (mois). */
  transactionsLookbackMonths: number;
  /** Fenêtre d'analyse des DPE (mois). */
  dpeLookbackMonths: number;
  now: Date;
  log: (level: LogLevel, message: string, data?: Record<string, unknown>) => void;
}

export interface ConnectorStats {
  fetched: number;
  inserted: number;
  updated: number;
  unchanged: number;
  statusChanges?: number;
  errors: string[];
}

export interface Connector {
  id: string;
  label: string;
  run(ctx: SyncContext): Promise<ConnectorStats>;
}

export const emptyStats = (): ConnectorStats => ({ fetched: 0, inserted: 0, updated: 0, unchanged: 0, errors: [] });

export function monthsAgo(now: Date, months: number) {
  const d = new Date(now);
  d.setMonth(d.getMonth() - months);
  return d.toISOString().slice(0, 10);
}

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
