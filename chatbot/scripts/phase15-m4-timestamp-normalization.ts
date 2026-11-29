/**
 * Normalizes timestamps returned by the PostgreSQL adapter for exact test
 * comparisons. Timestamp-without-time-zone columns in this repository carry
 * UTC wall-clock values written from ISO UTC strings. Callers must first verify
 * that the PostgreSQL session timezone is UTC. An offset-bearing string is
 * instead interpreted as its stated instant. A Date is already an instant.
 */
export type DatabaseTimestamp = Date | string;

const DATABASE_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}(?::?\d{2})?)?$/iu;

export function normalizeDatabaseTimestamp(value: DatabaseTimestamp): string {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) {
      throw new TypeError("invalid_database_timestamp");
    }
    return value.toISOString();
  }

  const match = DATABASE_TIMESTAMP_PATTERN.exec(value);
  if (!match) {
    throw new TypeError("invalid_database_timestamp");
  }

  const [year, month, day, hour, minute, second] = match
    .slice(1, 7)
    .map(Number);
  const fraction = match[7] ?? "";
  const timezone = match[8] ?? "Z";
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined ||
    year < 1 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    (fraction.length > 3 && /[1-9]/u.test(fraction.slice(3)))
  ) {
    throw new TypeError("invalid_database_timestamp");
  }

  const wallClock = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second)
  );
  if (
    wallClock.getUTCFullYear() !== year ||
    wallClock.getUTCMonth() !== month - 1 ||
    wallClock.getUTCDate() !== day
  ) {
    throw new TypeError("invalid_database_timestamp");
  }

  let normalizedTimezone = timezone.toUpperCase();
  if (normalizedTimezone !== "Z") {
    const offsetMatch = /^([+-])(\d{2})(?::?(\d{2}))?$/u.exec(
      normalizedTimezone
    );
    if (!offsetMatch) {
      throw new TypeError("invalid_database_timestamp");
    }
    const offsetHours = Number(offsetMatch[2]);
    const offsetMinutes = Number(offsetMatch[3] ?? "0");
    if (offsetHours > 23 || offsetMinutes > 59) {
      throw new TypeError("invalid_database_timestamp");
    }
    normalizedTimezone = `${offsetMatch[1]}${offsetMatch[2]}:${String(
      offsetMinutes
    ).padStart(2, "0")}`;
  }

  const milliseconds = fraction.slice(0, 3).padEnd(3, "0");
  const instant = new Date(
    `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.${milliseconds}${normalizedTimezone}`
  );
  if (!Number.isFinite(instant.getTime())) {
    throw new TypeError("invalid_database_timestamp");
  }
  return instant.toISOString();
}
