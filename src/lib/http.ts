/**
 * Client HTTP pour les connecteurs : délais, reprises avec backoff exponentiel,
 * respect de Retry-After et limitation de débit par hôte (gestion des quotas API).
 */
export class HttpError extends Error {
  constructor(public status: number, public url: string, body: string) {
    super(`HTTP ${status} sur ${new URL(url).host}${new URL(url).pathname} — ${body.slice(0, 200)}`);
  }
}

const HOST_LIMITS: Record<string, number> = {
  // requêtes / seconde maximum, en dessous des quotas publiés
  "data.geopf.fr": 20, // Géoplateforme : 50 req/s/IP
  "apicarto.ign.fr": 5,
  "api.bdnb.io": 1.5, // 120 req/min sans clé
  "data.ademe.fr": 5,
  "data.statistiques.developpement-durable.gouv.fr": 4,
  "files.data.gouv.fr": 8,
  "geo.api.gouv.fr": 10,
  "recherche-entreprises.api.gouv.fr": 5, // quota publié : 7 req/s
  "bodacc-datadila.opendatasoft.com": 4,
};
const nextSlot = new Map<string, number>();

async function throttle(host: string) {
  const rps = HOST_LIMITS[host];
  if (!rps) return;
  const interval = 1000 / rps;
  const now = Date.now();
  const slot = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, slot + interval);
  if (slot > now) await sleep(slot - now);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface FetchOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
  /** Statuts HTTP considérés comme « pas de donnée » plutôt qu'erreur (ex. 404 DVF pour une commune sans fichier). */
  allowStatus?: number[];
}

export async function fetchWithRetry(url: string, opts: FetchOptions = {}): Promise<Response> {
  const { timeoutMs = 60_000, retries = 4, allowStatus = [], ...init } = opts;
  const host = new URL(url).host;
  let attempt = 0;
  let lastErr: unknown;
  while (attempt <= retries) {
    await throttle(host);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        signal: ctrl.signal,
        headers: { "User-Agent": "BuildingRadar/0.1 (+open-data connector)", Accept: "*/*", ...(init.headers ?? {}) },
      });
      if (res.ok || allowStatus.includes(res.status)) return res;
      const retryable = res.status === 429 || res.status >= 500;
      const body = await res.text().catch(() => "");
      lastErr = new HttpError(res.status, url, body);
      if (!retryable) throw lastErr;
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : backoff(attempt));
    } catch (e) {
      if (e instanceof HttpError && !(e.status === 429 || e.status >= 500)) throw e;
      lastErr = e;
      await sleep(backoff(attempt));
    } finally {
      clearTimeout(timer);
    }
    attempt++;
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Échec réseau : ${url}`);
}

function backoff(attempt: number) {
  return Math.min(30_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 500);
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const res = await fetchWithRetry(url, { ...opts, headers: { Accept: "application/json", ...(opts.headers ?? {}) } });
  return (await res.json()) as T;
}
