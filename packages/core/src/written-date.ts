const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const two = (n: number) => String(n).padStart(2, "0");

/** The date some words read as, as YYYY-MM-DD: "Tuesday, 10/20/2026" (month first), "2026-10-20", "20 October 2026", "October 20, 2026". */
export function writtenDate(words: string): string | undefined {
  const t = words.trim().replace(/^[a-z]+day,?\s*/i, "");
  const ymd = (y: number, m: number, d: number) => {
    const s = `${y}-${two(m)}-${two(d)}`;
    const at = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(s) ? s : undefined;
  };
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) return ymd(Number(m[3]), Number(m[1]), Number(m[2]));
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return ymd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i.exec(t);
  if (m && MONTHS.includes(m[2]!.toLowerCase())) return ymd(Number(m[3]), MONTHS.indexOf(m[2]!.toLowerCase()) + 1, Number(m[1]));
  m = /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i.exec(t);
  if (m && MONTHS.includes(m[1]!.toLowerCase())) return ymd(Number(m[3]), MONTHS.indexOf(m[1]!.toLowerCase()) + 1, Number(m[2]));
  return undefined;
}
