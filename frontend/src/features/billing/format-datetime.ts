const ZONE = "America/Bogota";

const dateTimeParts = new Intl.DateTimeFormat("es-CO", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h12",
});

/** `DD/MM/YYYY hh:mm:ss a. m.|p. m.` in America/Bogota; «—» when empty, unparsable input unchanged. */
export function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return value;
  const parts = Object.fromEntries(dateTimeParts.formatToParts(instant).map((part) => [part.type, part.value]));
  const period = /^p/i.test(parts.dayPeriod ?? "") ? "p. m." : "a. m.";
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}:${parts.second} ${period}`;
}

/** `DD/MM/YYYY` for DATE-only values (`YYYY-MM-DD`); no timezone conversion, so the day never shifts. */
export function formatDate(value?: string | null) {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

const isoDayInBogota = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** ISO calendar day (`YYYY-MM-DD`) in America/Bogota, optionally shifted by whole days. */
export function bogotaDay(daysFromToday = 0, now = new Date()) {
  const parts = Object.fromEntries(isoDayInBogota.formatToParts(now).map((part) => [part.type, part.value]));
  const shifted = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + daysFromToday));
  return shifted.toISOString().slice(0, 10);
}
