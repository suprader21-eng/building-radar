/**
 * Fonds de carte. Tous issus de services publics (Géoplateforme IGN, licence Etalab 2.0) ou de CARTO (attribution requise).
 * Le fond « Sombre » est le Plan IGN v2 inversé côté rendu (aucune dépendance à un fournisseur privé).
 */
import * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";

// Worker MapLibre servi depuis public/ (copié par scripts/copy-maplibre-worker.mjs)
if (typeof window !== "undefined") maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

const wmts = (layer: string, format = "image/png", style = "normal") =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${encodeURIComponent(style)}&TILEMATRIXSET=PM&FORMAT=${format}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

export const IGN_ATTRIB = '© <a href="https://www.ign.fr/" target="_blank">IGN</a> Géoplateforme';
export const GLYPHS = "https://data.geopf.fr/annexes/ressources/vectorTiles/fonts/{fontstack}/{range}.pbf";
export const FONT = ["Source Sans Pro Regular"];

export type BaseMap = "dark" | "plan" | "ortho";
export const BASEMAPS: { key: BaseMap; label: string }[] = [
  { key: "dark", label: "Sombre" },
  { key: "plan", label: "Plan IGN" },
  { key: "ortho", label: "Photo aérienne" },
];

export function baseStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {
      plan: { type: "raster", tiles: [wmts("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2")], tileSize: 256, maxzoom: 19, attribution: IGN_ATTRIB },
      ortho: { type: "raster", tiles: [wmts("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg")], tileSize: 256, maxzoom: 20, attribution: IGN_ATTRIB },
      cadastre: { type: "raster", tiles: [wmts("CADASTRALPARCELS.PARCELLAIRE_EXPRESS", "image/png", "PCI vecteur")], tileSize: 256, minzoom: 14, maxzoom: 20, attribution: IGN_ATTRIB },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#111316" } },
      { id: "base-dark", type: "raster", source: "plan", paint: { "raster-brightness-min": 1, "raster-brightness-max": 0, "raster-saturation": -0.85, "raster-contrast": 0.1, "raster-hue-rotate": 180, "raster-opacity": 0.9 } },
      { id: "base-plan", type: "raster", source: "plan", layout: { visibility: "none" } },
      { id: "base-ortho", type: "raster", source: "ortho", layout: { visibility: "none" } },
      { id: "cadastre", type: "raster", source: "cadastre", minzoom: 15, layout: { visibility: "none" }, paint: { "raster-opacity": 0.85 } },
    ],
  };
}

export function setBase(map: maplibregl.Map, base: BaseMap) {
  for (const b of ["dark", "plan", "ortho"] as const) map.setLayoutProperty(`base-${b}`, "visibility", b === base ? "visible" : "none");
}
