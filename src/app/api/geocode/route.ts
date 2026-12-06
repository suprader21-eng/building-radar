import { route, HttpError } from "@/lib/server/api";
import { searchAddress } from "@/lib/connectors/geocoder";
import { HttpError as FetchError } from "@/lib/http";

/** Recherche d'adresse (Géoplateforme IGN, service public gratuit). */
export const GET = route(async ({ req }) => {
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 3) return [];
  try {
    return await searchAddress(q.slice(0, 200), { limit: 6 });
  } catch (e) {
    if (e instanceof FetchError) throw new HttpError(502, "Service de géocodage IGN indisponible, réessayez.");
    throw e;
  }
}, { limit: 120 });
