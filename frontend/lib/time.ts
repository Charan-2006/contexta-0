/**
 * Backend timestamps are UTC but usually serialized without an offset
 * ("2026-12-12T14:57:14.180694"). `new Date()` would read those as local time,
 * shifting every clock and "x ago" label by the viewer's UTC offset.
 */
export function parseApiDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  let date: Date;
  if (typeof value === "number") {
    date = new Date(value * 1000);
  } else {
    const hasTime = value.includes("T") || /\d \d/.test(value);
    const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
    date = new Date(hasTime && !hasZone ? `${value.replace(" ", "T")}Z` : value);
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatTimeAgo(value: string | number | null | undefined): string {
  const date = parseApiDate(value);
  if (!date) return "never";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}
