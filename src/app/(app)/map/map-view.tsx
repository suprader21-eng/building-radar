"use client";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { OpportunityFilters } from "@/components/opportunities/filters";
import { Skeleton, StateMessage } from "@/components/ui/states";
import Link from "next/link";
import { Button } from "@/components/ui/button";

const OpportunityMap = dynamic(() => import("@/components/map/opportunity-map").then((m) => m.OpportunityMap), { ssr: false, loading: () => <Skeleton className="h-full w-full" /> });

export function MapView({ sectors }: { sectors: { id: string; name: string }[] }) {
  const params = useSearchParams();
  const query = new URLSearchParams(params.toString());
  for (const k of ["lat", "lon", "km", "zone", "page", "sort"]) query.delete(k);
  if (!sectors.length)
    return <StateMessage kind="nodata" title="Aucun secteur surveillé" action={<Button asChild><Link href="/sectors">Créer un secteur</Link></Button>}>La carte affiche les opportunités détectées dans vos secteurs.</StateMessage>;
  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col gap-3">
      <div className="flex items-baseline justify-between"><h1 className="text-xl font-semibold tracking-tight">Carte des opportunités</h1></div>
      <OpportunityFilters sectors={sectors} showSort={false} />
      <div className="min-h-0 flex-1"><OpportunityMap query={query.toString()} /></div>
    </div>
  );
}
