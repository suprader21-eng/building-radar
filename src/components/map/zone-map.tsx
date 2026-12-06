"use client";
/** Petite carte de sélection de zone : affiche un rayon ou permet de dessiner un polygone. */
import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Button } from "@/components/ui/button";
import { baseStyle } from "./styles";

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export function ZoneMap({ mode, center, radiusKm, onPolygon }: { mode: "radius" | "polygon"; center?: { lon: number; lat: number } | null; radiusKm?: number; onPolygon?: (p: GeoJSON.Polygon | null) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const pts = useRef<[number, number][]>([]);
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    const m = new maplibregl.Map({ container: el.current!, style: baseStyle(), center: center ? [center.lon, center.lat] : [3.87, 43.65], zoom: 10, attributionControl: { compact: true } });
    map.current = m;
    m.on("load", () => {
      m.addSource("z", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "z-fill", type: "fill", source: "z", filter: ["==", "$type", "Polygon"], paint: { "fill-color": "#338ced", "fill-opacity": 0.12 } });
      m.addLayer({ id: "z-line", type: "line", source: "z", paint: { "line-color": "#338ced", "line-width": 2 } });
      m.addLayer({ id: "z-pts", type: "circle", source: "z", filter: ["==", "$type", "Point"], paint: { "circle-radius": 4, "circle-color": "#fbbf24" } });
      setReady(true);
    });
    return () => m.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Rayon
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || mode !== "radius") return;
    const src = m.getSource("z") as GeoJSONSource;
    if (!center || !radiusKm) { src.setData(EMPTY); return; }
    const coords: [number, number][] = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * 2 * Math.PI;
      coords.push([center.lon + (radiusKm / (111.32 * Math.cos((center.lat * Math.PI) / 180))) * Math.cos(a), center.lat + (radiusKm / 110.574) * Math.sin(a)]);
    }
    src.setData({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coords] } });
    const b = new maplibregl.LngLatBounds();
    coords.forEach((c) => b.extend(c));
    m.fitBounds(b, { padding: 20, duration: 300 });
  }, [mode, center, radiusKm, ready]);

  // Dessin
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || mode !== "polygon") return;
    m.doubleClickZoom.disable();
    const render = () => {
      const p = pts.current;
      const feats: GeoJSON.Feature[] = p.map((c) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: c } }));
      if (p.length >= 3) feats.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...p, p[0]]] } });
      else if (p.length === 2) feats.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: p } });
      (m.getSource("z") as GeoJSONSource).setData({ type: "FeatureCollection", features: feats });
      setCount(p.length);
    };
    const click = (e: MapMouseEvent) => {
      if (closedRef.current) return;
      pts.current.push([Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))]);
      render();
      onPolygon?.(null);
    };
    m.on("click", click);
    m.getCanvas().style.cursor = "crosshair";
    return () => { m.off("click", click); m.getCanvas().style.cursor = ""; };
  }, [mode, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const closedRef = useRef(false);

  function close() {
    if (pts.current.length < 3) return;
    closedRef.current = true;
    setClosed(true);
    onPolygon?.({ type: "Polygon", coordinates: [[...pts.current, pts.current[0]]] });
  }
  function reset() {
    pts.current = [];
    closedRef.current = false;
    setClosed(false);
    setCount(0);
    (map.current?.getSource("z") as GeoJSONSource | undefined)?.setData(EMPTY);
    onPolygon?.(null);
  }

  return (
    <div className="relative h-64 overflow-hidden rounded-lg border border-border">
      <div ref={el} style={{ position: "absolute", inset: 0 }} />
      {mode === "polygon" && (
        <div className="absolute left-2 top-2 flex items-center gap-2 rounded-md bg-surface/95 p-1 text-xs shadow">
          <span className="px-1 text-muted">{closed ? "Zone fermée" : `${count} sommet(s) — cliquez sur la carte`}</span>
          {!closed && <Button size="sm" type="button" disabled={count < 3} onClick={close}>Fermer la zone</Button>}
          {count > 0 && <Button size="sm" type="button" variant="ghost" onClick={reset}>Effacer</Button>}
        </div>
      )}
    </div>
  );
}
