/** Local-time calendar helpers. Dates stay as YYYY-MM-DD strings to avoid UTC drift. */

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseISODate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function shortDate(iso: string): string {
  return parseISODate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dayName(iso: string): string {
  return DAY_NAMES[parseISODate(iso).getDay()];
}

/** Monday of the week that contains `iso`. */
export function weekStartISO(iso: string = todayISO()): string {
  const day = parseISODate(iso).getDay();
  return addDays(iso, day === 0 ? -6 : 1 - day);
}

/** The seven dates Monday → Sunday for the week containing `iso`. */
export function weekDays(iso: string = todayISO()): string[] {
  const start = weekStartISO(iso);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** Last `count` dates ending at `iso`, oldest first. */
export function recentDays(iso: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => addDays(iso, index - (count - 1)));
}
