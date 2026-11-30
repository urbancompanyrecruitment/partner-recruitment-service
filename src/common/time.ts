import dayjs, { type Dayjs } from 'dayjs';
import timezone from 'dayjs/plugin/timezone.js';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);
dayjs.extend(timezone);

export const DB_DATE_TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss.SSS';

export const ISO_DATE_FORMAT = 'YYYY-MM-DD';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const DAY_FIRST_DATE_PATTERN = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

export const WALL_CLOCK_FORMAT = 'YYYY-MM-DD HH:mm:ss';

export const toIsoDateTime = (dbValue: string): string => dayjs.utc(dbValue, DB_DATE_TIME_FORMAT).toISOString();

export const toOptionalIsoDateTime = (dbValue: string | null): string | undefined =>
  dbValue ? toIsoDateTime(dbValue) : undefined;

export const nowIn = (timeZone: string): Dayjs => dayjs().tz(timeZone);

export const addHours = (date: Date, hours: number): Date => dayjs(date).add(hours, 'hour').toDate();

export const todayIsoDate = (): string => dayjs().format(ISO_DATE_FORMAT);

const toCalendarDate = (year: string, month: string, day: string): string | undefined => {
  const isoDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;

  return dayjs.utc(isoDate).format(ISO_DATE_FORMAT) === isoDate ? isoDate : undefined;
};

export const isIsoDate = (value: string): boolean => {
  const match = ISO_DATE_PATTERN.exec(value);

  return Boolean(match && toCalendarDate(match[1], match[2], match[3]));
};

export const parseDateCell = (raw: string): string | undefined => {
  const iso = ISO_DATE_PATTERN.exec(raw);

  if (iso) return toCalendarDate(iso[1], iso[2], iso[3]);

  const dayFirst = DAY_FIRST_DATE_PATTERN.exec(raw);

  return dayFirst ? toCalendarDate(dayFirst[3], dayFirst[2], dayFirst[1]) : undefined;
};

export { dayjs };
export type { Dayjs };
