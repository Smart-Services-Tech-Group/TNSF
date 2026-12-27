// Calendar dates and local admin date/time fields are interpreted in India Standard Time (UTC+05:30).
const IST_OFFSET = '+05:30';
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const ZONED_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:Z|([+-])(\d{2}):(\d{2}))$/;

function validDateTimeParts(year, month, day, hour, minute, second = 0) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

function parseZoned(value) {
  const match = ZONED_DATETIME.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '0', , offsetSign, offsetHour, offsetMinute] = match;
  if (!validDateTimeParts(Number(year), Number(month), Number(day), Number(hour), Number(minute), Number(second))) return null;
  if (offsetSign && (Number(offsetHour) > 23 || Number(offsetMinute) > 59)) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseLocalIst(value) {
  const match = LOCAL_DATETIME.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '0'] = match;
  if (!validDateTimeParts(Number(year), Number(month), Number(day), Number(hour), Number(minute), Number(second))) return null;
  const parsed = new Date(`${value}${IST_OFFSET}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// Date-only deadlines mean the end of that calendar day in India time.
export function normalizeDeadline(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const dateOnly = DATE_ONLY.exec(trimmed);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    if (!validDateTimeParts(Number(year), Number(month), Number(day), 0, 0)) return null;
    return new Date(`${trimmed}T23:59:59.999${IST_OFFSET}`).toISOString();
  }
  const local = parseLocalIst(trimmed);
  if (local) return local.toISOString();
  const zoned = parseZoned(trimmed);
  return zoned ? zoned.toISOString() : null;
}

// Live session times must include a clock time; bare local values are IST.
export function normalizeSessionDateTime(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const local = parseLocalIst(trimmed);
  if (local) return local.toISOString();
  const zoned = parseZoned(trimmed);
  return zoned ? zoned.toISOString() : null;
}
