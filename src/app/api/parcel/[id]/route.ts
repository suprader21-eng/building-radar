import { route, HttpError } from "@/lib/server/api";
import { parcelGeometry } from "@/lib/connectors/geocoder";

/** Contour cadastral d'une parcelle (API Carto IGN, données publiques). */
export const GET = route<{ id: string }>(async ({ params }) => {
  if (!/^[0-9AB]{5}[0-9]{3}[0-9A-Z]{2}[0-9]{4}$/.test(params.id)) throw new HttpError(400, "Identifiant de parcelle invalide");
  const f = await parcelGeometry(params.id).catch(() => null);
  if (!f) throw new HttpError(404, "Parcelle introuvable ou service cadastre indisponible");
  return f;
}, { limit: 120 });
