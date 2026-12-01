/** Date helpers. Inputs use ISO (YYYY-MM-DD); the BCB APIs want MM-DD-YYYY or DD/MM/YYYY. */

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    throw new Error(`Invalid date: ${iso}`);
  }
  return date;
}

export function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

/** Today in Brasília time, as a UTC-midnight Date. */
export function todayBr(now = new Date()): Date {
  return parseIso(now.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));
}

export function toBcbOdata(date: Date): string {
  const [y, m, d] = toIso(date).split("-");
  return `${m}-${d}-${y}`;
}

export function toBr(date: Date): string {
  const [y, m, d] = toIso(date).split("-");
  return `${d}/${m}/${y}`;
}

export function brToIso(br: string): string {
  const [d, m, y] = br.split("/");
  return `${y}-${m}-${d}`;
}
