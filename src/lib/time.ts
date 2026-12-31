import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

dayjs.extend(utc);
dayjs.extend(timezone);

/**
 * The one place that formats dates and times. The market runs on Indian time, so everything the app shows is in IST
 * no matter where the browser or the server is. (The virtual-trading rules in paperCore.ts do their own fixed
 * IST arithmetic, which is exact because India has no daylight saving.)
 */
export const IST = 'Asia/Kolkata';

/** A dayjs in IST for a timestamp in milliseconds. */
export const ist = (ms: number | Date = Date.now()) => dayjs(ms).tz(IST);

/** 22 Dec 2026, 4:05 pm */
export const fmtDateTime = (ms: number | Date) => ist(ms).format('D MMM YYYY, h:mm a');

/** 22 Dec 26 */
export const fmtDay = (ms: number) => ist(ms).format('DD MMM YY');

/** Dec 26 */
export const fmtMonth = (ms: number) => ist(ms).format('MMM YY');

/** 14:30 (24-hour clock, now by default) */
export const fmtClock = (ms: number | Date = Date.now()) => ist(ms).format('HH:mm');

/**
 * Label of a candle, whose `ts` is in SECONDS: "22 Dec 26" on daily charts; "22 Dec, 14:30" on intraday charts
 * (the year is added with `long`).
 */
export const fmtCandleTime = (ts: number, intraday: boolean, long = false) =>
  ist(ts * 1000).format(`DD MMM${long || !intraday ? ' YY' : ''}${intraday ? ', HH:mm' : ''}`);

/** 2026-12-22 (the UTC calendar day of a millisecond timestamp). */
export const utcDay = (ms: number) => dayjs.utc(ms).format('YYYY-MM-DD');

/** Milliseconds of a UTC calendar day written as YYYY-MM-DD. */
export const utcDayToMs = (day: string) => dayjs.utc(day).valueOf();
