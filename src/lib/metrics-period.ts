const TZ = "America/El_Salvador";

export function metricDate(date: string | null | undefined): string {
  if (!date) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(parsed);
}

export function cleanMetricMonths(months: readonly string[]): string[] {
  return [...new Set(months.filter((m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)))].sort();
}

export function metricPeriodMatches(date: string | null | undefined, period: string, months: readonly string[], from: string, to: string): boolean {
  const day = metricDate(date);
  if (period === "months") return Boolean(day) && months.includes(day.slice(0, 7));
  if (!from && !to) return true;
  return Boolean(day) && (!from || day >= from) && (!to || day <= to);
}

export function metricMonthLabel(month: string): string {
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString("es-SV", { month: "long", year: "numeric", timeZone: TZ });
}