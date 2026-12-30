/** Due dates are calendar days ("2030-05-01"), so noon keeps them in the right day in every time zone. */
const parseDay = (day: string) => new Date(day.slice(0, 10) + "T12:00:00");

const toDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

export function dayFromToday(offset: number): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return toDay(date);
}

export const daysUntil = (day: string) =>
  Math.round((parseDay(day).getTime() - parseDay(dayFromToday(0)).getTime()) / 864e5);

/** Offset of the next given weekday (0 is Sunday), never today. */
export const daysUntilWeekday = (weekday: number) => (weekday - new Date().getDay() + 6) % 7 + 1;

export const weekday = (day: string) => parseDay(day).getDay();

export function formatDay(day: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  const date = parseDay(day);
  // Near New Year, "Jan 8" is clear without its year. Show the year only for days that are far away.
  const otherYear = options.month && date.getFullYear() !== new Date().getFullYear() && Math.abs(daysUntil(day)) > 180;
  return date.toLocaleDateString("en-US", otherYear ? { ...options, year: "numeric" } : options);
}

/** Timestamps from the API are instants. Show them as a day in the reader's time zone. */
export const formatTimestamp = (timestamp: string, options?: Intl.DateTimeFormatOptions) =>
  formatDay(toDay(new Date(timestamp)), options);

export function dueText(day: string) {
  const days = daysUntil(day);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  if (days > 1 && days < 7) return `${formatDay(day, { weekday: "short" })} ${parseDay(day).getDate()}`;
  return formatDay(day);
}

export function timeAgo(timestamp: string) {
  const minutes = Math.floor((Date.now() - new Date(timestamp).getTime()) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 43200) return `${Math.floor(minutes / 1440)}d`;
  return formatTimestamp(timestamp);
}

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** "MEMBER" to "Member". */
export const sentence = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ");
