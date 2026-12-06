import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const fmtNumber = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined || Number.isNaN(Number(n)) ? "—" : Number(n).toLocaleString("fr-FR", { maximumFractionDigits: digits });

export const fmtEuro = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : `${Math.round(Number(n)).toLocaleString("fr-FR")} €`;

export const fmtSurface = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${fmtNumber(n, 1)} m²`);

export function fmtDate(d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" }) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d.length === 10 ? `${d}T00:00:00` : d) : d;
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("fr-FR", opts);
}

export function fmtRelative(d: string | Date | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  const diff = (Date.now() - date.getTime()) / 1000;
  if (diff < 60) return "à l'instant";
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 30) return `il y a ${Math.floor(diff / 86400)} j`;
  return fmtDate(date);
}
