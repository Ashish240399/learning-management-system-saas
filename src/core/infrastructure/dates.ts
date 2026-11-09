/** Local-calendar date helpers (avoid UTC shifting a date across midnight). */
export function isoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(offset: number, from: Date = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + offset);
  return isoDate(d);
}

export function parseISODate(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00`);
}
