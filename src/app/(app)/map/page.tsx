import { Suspense } from "react";
import { requireUser } from "@/lib/server/auth";
import { withUser } from "@/lib/server/db";
import { MapView } from "./map-view";

export const metadata = { title: "Carte — Building Radar" };

export default async function MapPage() {
  const s = await requireUser();
  const sectors = await withUser(s.userId, (tx) => tx<{ id: string; name: string }[]>`select id, name from sectors order by created_at`);
  return (
    <Suspense>
      <MapView sectors={[...sectors]} />
    </Suspense>
  );
}
