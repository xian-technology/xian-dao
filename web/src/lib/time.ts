export const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86400;

const UNITS = [[DAY, "day"], [HOUR, "hour"], [MINUTE, "minute"]] as const;
const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? "" : "s"}`;

/** "3 days", "1 day 12 hours", "5 minutes": the two largest units, "no time" for zero. */
export function duration(seconds: number): string {
  if (seconds <= 0) return "no time";
  if (seconds < MINUTE) return count(Math.ceil(seconds), "second");
  const first = UNITS.findIndex(([size]) => seconds >= size);
  const [size, name] = UNITS[first]!;
  const whole = Math.floor(seconds / size);
  const next = UNITS[first + 1];
  const rest = next ? Math.floor((seconds - whole * size) / next[0]) : 0;
  return rest && next ? `${count(whole, name)} ${count(rest, next[1])}` : count(whole, name);
}

/** The time between now and a date, in either direction: "in 2 days", "3 hours ago". */
export function fromNow(date: Date, now: number): string {
  const seconds = (date.getTime() - now) / 1000;
  return seconds >= 0 ? `in ${duration(seconds)}` : `${duration(-seconds)} ago`;
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const dateText = (date: Date) => DATE.format(date);
