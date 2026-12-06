import { route } from "@/lib/server/api";
import { searchCommunes } from "@/lib/connectors/communes";

export const GET = route(async ({ req }) => {
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return [];
  return searchCommunes(q.slice(0, 80), 12);
});
