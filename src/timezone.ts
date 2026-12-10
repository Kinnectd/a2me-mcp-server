import { requestContext } from './request-context.js';

/** A calendar date (month is 1-12) as seen on a wall clock in some timezone. */
export interface YMD {
  year: number;
  month: number;
  day: number;
}

/** Returns `tz` when it is a usable IANA zone name, else undefined (caller falls back to UTC). */
export function validTimeZone(tz: unknown): string | undefined {
  if (typeof tz !== 'string') return undefined;
  const t = tz.trim();
  if (!t || t.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: t });
    return t;
  } catch {
    return undefined;
  }
}

/**
 * Reads the member's IANA timezone from a tool call's request `_meta`. ChatGPT's Apps SDK sends
 * `openai/userLocation` = { city, region, country, timezone, longitude, latitude }. Anything
 * missing or malformed yields undefined (UTC fallback).
 */
export function timeZoneFromMeta(meta: unknown): string | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const loc = (meta as Record<string, unknown>)['openai/userLocation'];
  if (!loc || typeof loc !== 'object') return undefined;
  return validTimeZone((loc as Record<string, unknown>).timezone);
}

/** The current request's timezone (undefined = UTC). */
export function currentTimeZone(): string | undefined {
  return requestContext.getStore()?.timeZone;
}

/** The calendar date of an instant in `tz` (UTC when tz is absent or invalid). */
export function ymdInZone(d: Date, tz?: string): YMD {
  const zone = validTimeZone(tz);
  if (!zone) {
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** Today's `YYYY-MM-DD` in `tz` (UTC when absent). */
export function todayIsoInZone(tz?: string, now: Date = new Date()): string {
  const { year, month, day } = ymdInZone(now, tz);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
