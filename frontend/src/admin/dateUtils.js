// Admin date fields use India Standard Time (UTC+05:30) and are sent to the API as UTC ISO timestamps.
const IST_OFFSET = '+05:30';
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function assertValidDateParts(datePart) {
  const [year, month, day] = datePart.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new Error('Enter a valid date.');
  }
}

function toIso(iso) {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) throw new Error('Enter a valid date and time.');
  return parsed.toISOString();
}

export function dateOnlyToUtc(value, { endOfDay = true } = {}) {
  if (typeof value !== 'string' || !DATE_ONLY.test(value.trim())) throw new Error('Enter a valid date.');
  const datePart = value.trim();
  assertValidDateParts(datePart);
  const time = endOfDay ? '23:59:59.999' : '00:00:00.000';
  return toIso(`${datePart}T${time}${IST_OFFSET}`);
}

export function istLocalDateTimeToUtc(value) {
  if (typeof value !== 'string') throw new Error('Enter a valid date and time.');
  const trimmed = value.trim();
  const match = LOCAL_DATETIME.exec(trimmed);
  if (!match) throw new Error('Enter a valid date and time.');
  const [, year, month, day, hour, minute, second = '0'] = match;
  assertValidDateParts(`${year}-${month}-${day}`);
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) throw new Error('Enter a valid date and time.');
  const normalized = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  return toIso(`${normalized}${IST_OFFSET}`);
}
