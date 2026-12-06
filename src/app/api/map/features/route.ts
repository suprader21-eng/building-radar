import { route } from "@/lib/server/api";
import { withUser } from "@/lib/server/db";
import { parseFilters, whereFragment } from "@/lib/server/opportunity-query";

/** Opportunités géolocalisées au format GeoJSON (filtres identiques à la liste). */
export const GET = route(async ({ req, userId }) => {
  const f = parseFilters(new URL(req.url).searchParams);
  return withUser(userId, async (tx) => {
    const rows = await tx<{ id: string; title: string; score: number; priority: string; category: string; cancelled: boolean; status: string; city: string | null; parcel: string | null; lon: number; lat: number; last: string | null }[]>`
      select o.id, o.title, o.score, o.priority, o.category, o.is_cancelled cancelled, o.status, p.city, p.parcel_refs[1] parcel,
             st_x(p.location) lon, st_y(p.location) lat, o.last_event_date::text last
        from opportunities o join properties p on p.id = o.property_id
       where p.location is not null and ${whereFragment(tx, f)}
       order by o.score desc limit 8000`;
    const [{ unlocated }] = await tx<{ unlocated: number }[]>`
      select count(*)::int unlocated from opportunities o join properties p on p.id = o.property_id where p.location is null and ${whereFragment(tx, { ...f, lat: undefined, lon: undefined, km: undefined, zone: undefined })}`;
    const sectors = await tx<{ id: string; name: string; geometry: string | null }[]>`select id, name, st_asgeojson(geometry) geometry from sectors`;
    return {
      type: "FeatureCollection",
      unlocated,
      truncated: rows.length === 8000,
      sectors: sectors.filter((s) => s.geometry).map((s) => ({ type: "Feature", properties: { id: s.id, name: s.name }, geometry: JSON.parse(s.geometry!) })),
      features: rows.map((r) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [r.lon, r.lat] },
        properties: {
          id: r.id, title: r.title, score: r.score, priority: r.priority, category: r.category, status: r.status, city: r.city, parcel: r.parcel, last: r.last,
          // Code couleur : rouge prioritaire, gris annulé, vert neuf, orange rénovation, violet vente, bleu autorisation
          kind: r.cancelled ? "cancelled" : r.score >= 80 ? "priority" : r.category === "construction_neuve" ? "new" : r.category === "renovation" ? "renovation" : r.category === "vente" ? "sale" : "permit",
        },
      })),
    };
  });
});
