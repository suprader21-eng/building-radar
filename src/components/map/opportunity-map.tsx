"use client";
/**
 * Carte des opportunités (MapLibre) : regroupement (clusters), code couleur, recherche d'adresse,
 * filtre par rayon, zone dessinée, cadastre et contour de parcelle, fiche au clic.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, MapMouseEvent, MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { CircleDot, Layers, Loader2, PenLine, Trash2, X } from "lucide-react";
import { BASEMAPS, FONT, baseStyle, setBase, type BaseMap } from "./styles";
import { AddressSearch, type AddressHit } from "./address-search";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/input";
import { PriorityBadge, ScoreRing } from "@/components/ui/score";
import { CATEGORY } from "@/lib/labels";
import { cn, fmtDate } from "@/lib/utils";

export const MARKER_COLORS = {
  priority: { color: "#ef4444", label: "Prioritaire (score ≥ 80)" },
  new: { color: "#22c55e", label: "Construction neuve" },
  renovation: { color: "#f97316", label: "Rénovation" },
  sale: { color: "#a855f7", label: "Transaction" },
  permit: { color: "#3b82f6", label: "Autorisation d'urbanisme" },
  cancelled: { color: "#6b7280", label: "Annulé / refusé" },
} as const;

type Props = { query: string; onZoneChange?: (zone: { lat?: number; lon?: number; km?: number; zone?: string }) => void; initialZone?: { lat?: number; lon?: number; km?: number; zone?: string } };
type Selected = { id: string; title: string; score: number; priority: string; category: string; city: string | null; parcel: string | null; last: string | null };

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function circlePolygon(lon: number, lat: number, km: number, steps = 64): GeoJSON.Feature {
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    const dx = (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a);
    const dy = (km / 110.574) * Math.sin(a);
    coords.push([lon + dx, lat + dy]);
  }
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coords] } };
}

export function OpportunityMap({ query, onZoneChange, initialZone }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ count: number; unlocated: number; truncated: boolean } | null>(null);
  const [base, setBaseState] = useState<BaseMap>("dark");
  const [cadastre, setCadastre] = useState(false);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [drawing, setDrawing] = useState(false);
  const drawPts = useRef<[number, number][]>([]);
  const [radius, setRadius] = useState<{ lon: number; lat: number; km: number; label?: string } | null>(
    initialZone?.lat !== undefined && initialZone?.lon !== undefined && initialZone.km ? { lon: initialZone.lon, lat: initialZone.lat, km: initialZone.km } : null,
  );
  const [zone, setZone] = useState<string | null>(initialZone?.zone ?? null);
  const fitted = useRef(false);

  // Initialisation
  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({ container: el.current, style: baseStyle(), center: [3.85, 43.7], zoom: 10, attributionControl: { compact: true } });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "bottom-right");
    m.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    m.on("load", () => {
      m.addSource("sectors", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "sectors-line", type: "line", source: "sectors", paint: { "line-color": "#60a5fa", "line-width": 1.5, "line-dasharray": [3, 2], "line-opacity": 0.6 } });
      m.addSource("zone", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "zone-fill", type: "fill", source: "zone", paint: { "fill-color": "#338ced", "fill-opacity": 0.08 } });
      m.addLayer({ id: "zone-line", type: "line", source: "zone", paint: { "line-color": "#338ced", "line-width": 2 } });
      m.addSource("draw", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "draw-line", type: "line", source: "draw", paint: { "line-color": "#fbbf24", "line-width": 2, "line-dasharray": [2, 1] } });
      m.addLayer({ id: "draw-pts", type: "circle", source: "draw", filter: ["==", "$type", "Point"], paint: { "circle-radius": 4, "circle-color": "#fbbf24" } });
      m.addSource("parcel", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "parcel-fill", type: "fill", source: "parcel", paint: { "fill-color": "#fbbf24", "fill-opacity": 0.15 } });
      m.addLayer({ id: "parcel-line", type: "line", source: "parcel", paint: { "line-color": "#fbbf24", "line-width": 2 } });
      m.addSource("opps", { type: "geojson", data: EMPTY, cluster: true, clusterRadius: 44, clusterMaxZoom: 15,
        clusterProperties: { maxScore: ["max", ["get", "score"]] } });
      m.addLayer({ id: "clusters", type: "circle", source: "opps", filter: ["has", "point_count"],
        paint: {
          "circle-color": ["step", ["get", "maxScore"], "#3b82f6", 80, "#ef4444"],
          "circle-opacity": 0.85, "circle-stroke-color": "#181b20", "circle-stroke-width": 2,
          "circle-radius": ["step", ["get", "point_count"], 14, 10, 18, 50, 24, 200, 30],
        } });
      m.addLayer({ id: "cluster-count", type: "symbol", source: "opps", filter: ["has", "point_count"],
        layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": FONT, "text-size": 12 }, paint: { "text-color": "#ffffff" } });
      m.addLayer({ id: "points", type: "circle", source: "opps", filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["match", ["get", "kind"], ...Object.entries(MARKER_COLORS).flatMap(([k, v]) => [k, v.color]), "#3b82f6"] as never,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4, 14, 7, 17, 10],
          "circle-stroke-color": "#181b20", "circle-stroke-width": 2,
        } });
      m.on("click", "clusters", async (e: MapLayerMouseEvent) => {
        const f = m.queryRenderedFeatures(e.point, { layers: ["clusters"] })[0];
        const src = m.getSource("opps") as GeoJSONSource;
        const z = await src.getClusterExpansionZoom(f.properties.cluster_id);
        m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom: z });
      });
      m.on("click", "points", (e: MapLayerMouseEvent) => {
        const p = e.features?.[0]?.properties as Selected | undefined;
        if (p) setSelected({ ...p, parcel: p.parcel && p.parcel !== "null" ? p.parcel : null });
      });
      for (const l of ["clusters", "points"]) {
        m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
      }
      setReady(true);
    });
    return () => m.remove();
  }, []);

  // Chargement des données
  const load = useCallback(async () => {
    const m = map.current;
    if (!m || !ready) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams(query);
      if (radius) { params.set("lat", String(radius.lat)); params.set("lon", String(radius.lon)); params.set("km", String(radius.km)); }
      if (zone) params.set("zone", zone);
      const res = await fetch(`/api/map/features?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Erreur de chargement");
      (m.getSource("opps") as GeoJSONSource).setData(data);
      (m.getSource("sectors") as GeoJSONSource).setData({ type: "FeatureCollection", features: data.sectors });
      setMeta({ count: data.features.length, unlocated: data.unlocated, truncated: data.truncated });
      if (!fitted.current && data.features.length) {
        const b = new maplibregl.LngLatBounds();
        for (const f of data.features) b.extend(f.geometry.coordinates);
        m.fitBounds(b, { padding: 60, maxZoom: 14, duration: 0 });
        fitted.current = true;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setLoading(false);
    }
  }, [query, radius, zone, ready]);
  useEffect(() => { void load(); }, [load]);

  // Zone affichée (rayon ou polygone)
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const f = radius ? circlePolygon(radius.lon, radius.lat, radius.km) : zone ? { type: "Feature" as const, properties: {}, geometry: JSON.parse(zone) } : null;
    (m.getSource("zone") as GeoJSONSource).setData(f ? { type: "FeatureCollection", features: [f] } : EMPTY);
    onZoneChange?.(radius ? { lat: radius.lat, lon: radius.lon, km: radius.km } : zone ? { zone } : {});
  }, [radius, zone, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fond et cadastre
  useEffect(() => { if (map.current && ready) setBase(map.current, base); }, [base, ready]);
  useEffect(() => { if (map.current && ready) map.current.setLayoutProperty("cadastre", "visibility", cadastre ? "visible" : "none"); }, [cadastre, ready]);

  // Contour de parcelle de l'opportunité sélectionnée
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const src = m.getSource("parcel") as GeoJSONSource;
    src.setData(EMPTY);
    if (!selected?.parcel) return;
    let cancelled = false;
    fetch(`/api/parcel/${selected.parcel}`).then(async (r) => {
      if (!r.ok || cancelled) return;
      const f = await r.json();
      src.setData({ type: "FeatureCollection", features: [f] });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [selected, ready]);

  // Dessin d'une zone : clic = sommet, double-clic ou « Terminer » = fermeture
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !drawing) return;
    m.doubleClickZoom.disable();
    m.getCanvas().style.cursor = "crosshair";
    const render = () => {
      const pts = drawPts.current;
      const feats: GeoJSON.Feature[] = pts.map((p) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
      if (pts.length > 1) feats.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [...pts, pts[0]] } });
      (m.getSource("draw") as GeoJSONSource).setData({ type: "FeatureCollection", features: feats });
    };
    const click = (e: MapMouseEvent) => { drawPts.current.push([e.lngLat.lng, e.lngLat.lat]); render(); };
    const dbl = (e: MapMouseEvent) => { e.preventDefault(); finishDraw(); };
    m.on("click", click);
    m.on("dblclick", dbl);
    return () => {
      m.off("click", click);
      m.off("dblclick", dbl);
      m.getCanvas().style.cursor = "";
      setTimeout(() => m.doubleClickZoom.enable(), 0);
    };
  }, [drawing, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  function finishDraw() {
    const pts = drawPts.current.filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
    setDrawing(false);
    (map.current?.getSource("draw") as GeoJSONSource | undefined)?.setData(EMPTY);
    drawPts.current = [];
    if (pts.length < 3) return;
    setRadius(null);
    setZone(JSON.stringify({ type: "Polygon", coordinates: [[...pts, pts[0]].map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))])] }));
  }

  function onAddress(h: AddressHit) {
    map.current?.flyTo({ center: [h.lon, h.lat], zoom: h.type === "municipality" ? 13 : 16 });
    if (radius) setRadius({ ...radius, lon: h.lon, lat: h.lat, label: h.label });
  }

  return (
    <div className="relative h-full min-h-[480px] overflow-hidden rounded-xl border border-border">
      <div ref={el} style={{ position: "absolute", inset: 0 }} />
      {/* Barre d'outils */}
      <div className="absolute left-3 right-3 top-3 z-10 flex flex-wrap items-start gap-2">
        <AddressSearch onSelect={onAddress} className="w-full max-w-sm shadow-lg" />
        <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-surface/95 p-1 shadow-lg backdrop-blur">
          <Button size="sm" variant={radius ? "default" : "ghost"} onClick={() => {
            if (radius) return setRadius(null);
            const c = map.current!.getCenter();
            setZone(null);
            setRadius({ lon: c.lng, lat: c.lat, km: 5 });
          }} title="Filtrer par rayon autour du centre de la carte ou de l'adresse recherchée"><CircleDot className="size-4" /> Rayon</Button>
          {radius && (
            <select value={radius.km} onChange={(e) => setRadius({ ...radius, km: Number(e.target.value) })} className={cn(inputClass, "h-8 w-24")} aria-label="Rayon">
              {[1, 2, 5, 10, 15, 20, 30, 50].map((k) => <option key={k} value={k}>{k} km</option>)}
            </select>
          )}
          {!drawing ? (
            <Button size="sm" variant={zone ? "default" : "ghost"} onClick={() => { setSelected(null); drawPts.current = []; setDrawing(true); }}><PenLine className="size-4" /> Dessiner une zone</Button>
          ) : (
            <>
              <Button size="sm" onClick={finishDraw}>Terminer</Button>
              <Button size="sm" variant="ghost" onClick={() => { drawPts.current = []; setDrawing(false); (map.current?.getSource("draw") as GeoJSONSource).setData(EMPTY); }}>Annuler</Button>
            </>
          )}
          {(zone || radius) && !drawing && <Button size="sm" variant="ghost" onClick={() => { setZone(null); setRadius(null); }} title="Effacer la zone"><Trash2 className="size-4" /></Button>}
        </div>
        <div className="ml-auto flex gap-1 rounded-lg border border-border bg-surface/95 p-1 shadow-lg backdrop-blur">
          <Layers className="m-1.5 size-4 text-muted" />
          {BASEMAPS.map((b) => (
            <button key={b.key} onClick={() => setBaseState(b.key)} className={cn("rounded-md px-2 py-1 text-xs", base === b.key ? "bg-accent text-white" : "text-muted hover:text-fg")}>{b.label}</button>
          ))}
          <button onClick={() => setCadastre(!cadastre)} className={cn("rounded-md px-2 py-1 text-xs", cadastre ? "bg-amber-500/20 text-amber-300" : "text-muted hover:text-fg")} title="Parcelles cadastrales (zoom ≥ 15)">Cadastre</button>
        </div>
      </div>
      {drawing && <p className="absolute left-1/2 top-16 z-10 -translate-x-1/2 rounded-md bg-amber-500/90 px-3 py-1 text-xs font-medium text-black">Cliquez pour placer les sommets, double-cliquez pour terminer</p>}

      {/* Légende + état */}
      <div className="absolute bottom-8 left-3 z-10 rounded-lg border border-border bg-surface/95 p-3 text-xs shadow-lg backdrop-blur">
        <ul className="space-y-1">
          {Object.entries(MARKER_COLORS).map(([k, v]) => (
            <li key={k} className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: v.color }} /> {v.label}</li>
          ))}
        </ul>
        <p className="mt-2 border-t border-border pt-2 text-muted">
          {loading ? <span className="inline-flex items-center gap-1"><Loader2 className="size-3 animate-spin" /> Chargement…</span>
            : error ? <span className="text-red-400">{error}</span>
            : meta ? <>{meta.count.toLocaleString("fr-FR")} opportunités localisées{meta.unlocated ? ` · ${meta.unlocated} sans localisation` : ""}{meta.truncated ? " · affichage limité à 8 000" : ""}</> : null}
        </p>
      </div>

      {/* Fiche résumée */}
      {selected && (
        <div className="absolute bottom-8 right-14 z-10 w-80 rounded-xl border border-border bg-surface p-4 shadow-2xl">
          <button className="absolute right-2 top-2 text-muted hover:text-fg" onClick={() => setSelected(null)} aria-label="Fermer"><X className="size-4" /></button>
          <div className="flex gap-3">
            <ScoreRing score={Number(selected.score)} />
            <div className="min-w-0 pr-4">
              <p className="text-sm font-medium leading-snug">{selected.title}</p>
              <p className="mt-1 text-xs text-muted">{selected.city} · {CATEGORY[selected.category]?.label ?? selected.category}</p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-muted">
            <PriorityBadge priority={selected.priority} />
            <span>Dernier événement : {fmtDate(selected.last)}</span>
          </div>
          {selected.parcel && <p className="mt-2 text-[11px] text-muted">Parcelle {selected.parcel} (contour en jaune)</p>}
          <Button asChild size="sm" className="mt-3 w-full"><Link href={`/opportunities/${selected.id}`}>Ouvrir la fiche</Link></Button>
        </div>
      )}
    </div>
  );
}
