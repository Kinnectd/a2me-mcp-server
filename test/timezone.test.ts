import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { requestContext } from '../src/request-context.js';
import { timeZoneFromMeta, validTimeZone, ymdInZone, todayIsoInZone } from '../src/timezone.js';
import { daysUntilMonthDay, daysUntilDate } from '../src/client/a2me-api-client.js';
import { isUpcoming } from '../src/tools/get-trip-overview.js';

// 2026-12-10 21:00 UTC = 3 PM Dec 10 in Chicago. Use an evening instant: 2026-12-11 02:00 UTC
// = 8 PM Dec 10 in Chicago.
const EVENING = new Date('2026-12-11T02:00:00Z');

describe('timeZoneFromMeta', () => {
  it('reads openai/userLocation.timezone', () => {
    expect(timeZoneFromMeta({ 'openai/userLocation': { timezone: 'America/Chicago' } })).toBe(
      'America/Chicago',
    );
  });
  it.each([
    undefined,
    null,
    'x',
    {},
    { 'openai/userLocation': null },
    { 'openai/userLocation': 'America/Chicago' },
    { 'openai/userLocation': { timezone: 42 } },
    { 'openai/userLocation': { timezone: 'Not/AZone' } },
    { 'openai/userLocation': { timezone: '' } },
  ])('falls back to undefined for %j', (m) => {
    expect(timeZoneFromMeta(m)).toBeUndefined();
  });
  it('validTimeZone rejects garbage', () => {
    expect(validTimeZone('UTC')).toBe('UTC');
    expect(validTimeZone('nope')).toBeUndefined();
  });
});

describe('zone-aware dates', () => {
  it('event at 2026-12-31T01:00Z is Dec 30 in Chicago, Dec 31 in UTC', () => {
    const start = new Date('2026-12-31T01:00:00Z');
    expect(ymdInZone(start, 'America/Chicago')).toEqual({ year: 2026, month: 12, day: 30 });
    expect(ymdInZone(start)).toEqual({ year: 2026, month: 12, day: 31 });
  });
  it('days until that event from a Chicago evening is 20; UTC keeps the old answer', () => {
    const start = new Date('2026-12-31T01:00:00Z');
    expect(daysUntilDate(start, 'America/Chicago', EVENING)).toBe(20);
    expect(daysUntilDate(start, undefined, EVENING)).toBe(20); // UTC: Dec 31 - Dec 11
  });
  it('the reported bug: 7 PM Dec 31 CST seen at 21:00 UTC Dec 10', () => {
    const now = new Date('2026-12-11T03:00:00Z'); // 9 PM Dec 10 Chicago, Dec 11 UTC
    const start = new Date('2027-01-01T01:00:00Z'); // 7 PM Dec 31 CST
    expect(daysUntilDate(start, 'America/Chicago', now)).toBe(21);
    expect(daysUntilDate(start, undefined, now)).toBe(21); // UTC both shifted; same gap
    expect(ymdInZone(start, 'America/Chicago').day).toBe(31);
    expect(ymdInZone(start).day).toBe(1);
  });
  it('only the event crosses midnight: 20 days in Chicago, 21 in UTC', () => {
    // now = 3 PM Dec 10 in Chicago and Dec 10 in UTC; the event is 7 PM Dec 30 Chicago = Dec 31 UTC.
    const now = new Date('2026-12-10T21:00:00Z');
    const start = new Date('2026-12-31T01:00:00Z');
    expect(daysUntilDate(start, 'America/Chicago', now)).toBe(20);
    expect(daysUntilDate(start, undefined, now)).toBe(21);
  });
  it('birthday days-until in a US evening', () => {
    expect(daysUntilMonthDay('12-10', EVENING, 'America/Chicago')).toBe(0);
    expect(daysUntilMonthDay('12-10', EVENING)).toBe(364); // UTC thinks it is already Dec 11
    expect(daysUntilMonthDay('12-25', EVENING, 'America/Chicago')).toBe(15);
    expect(daysUntilMonthDay('12-25', EVENING)).toBe(14);
  });
  it('year boundary uses the member year', () => {
    const now = new Date('2027-01-01T03:00:00Z'); // Dec 31 2026 in Chicago
    expect(daysUntilMonthDay('01-01', now, 'America/Chicago')).toBe(1);
  });
});

describe('trip ended', () => {
  const trip = { endDate: '2026-12-10' } as never;
  it('is still on in Chicago on the last evening, over in UTC', () => {
    expect(todayIsoInZone('America/Chicago', EVENING)).toBe('2026-12-10');
    expect(isUpcoming(trip, 'America/Chicago', EVENING)).toBe(true);
    expect(isUpcoming(trip, undefined, EVENING)).toBe(false);
  });
});

describe('getUpcomingDates uses the request timezone', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('A2ME_USE_MOCK', 'false');
    vi.stubEnv('A2ME_API_URL', 'http://test.local/api');
    vi.useFakeTimers({ toFake: ['Date'] });
    // 3 PM Dec 10 in Chicago, still Dec 10 in UTC: only the event crosses midnight.
    vi.setSystemTime(new Date('2026-12-10T21:00:00Z'));
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url.includes('/events')
        ? {
            content: [
              {
                id: 'e1',
                title: "New Year's Eve game night",
                startTime: '2026-12-31T01:00:00Z',
                owner: { id: 'p1', username: 'j', fullName: 'J' },
              },
            ],
          }
        : { viewerUserId: 'u', members: [] };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function run(timeZone?: string) {
    const { A2MeApiClient } = await import('../src/client/a2me-api-client.js');
    const { requestContext: ctx } = await import('../src/request-context.js');
    const client = new A2MeApiClient('http://test.local/api', 'tok');
    return ctx.run({ a2meToken: 'tok', timeZone }, () => client.getUpcomingDates('u', 60));
  }

  it('shows 12-30 / 20 days in America/Chicago', async () => {
    const [e] = await run('America/Chicago');
    expect(e.date).toBe('12-30');
    expect(e.daysUntil).toBe(20);
  });
  it('keeps UTC behaviour without a zone', async () => {
    const [e] = await run(undefined);
    expect(e.date).toBe('12-31');
    expect(e.daysUntil).toBe(21);
  });
});

describe('mock mode uses the request timezone too', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('A2ME_USE_MOCK', 'true');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(EVENING); // Dec 10 in Chicago, Dec 11 in UTC
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  async function run(timeZone?: string) {
    const { A2MeApiClient } = await import('../src/client/a2me-api-client.js');
    const { requestContext: ctx } = await import('../src/request-context.js');
    const client = new A2MeApiClient('http://test.local/api', 'tok');
    return ctx.run({ a2meToken: 'tok', timeZone }, () => client.getUpcomingDates('u', 400));
  }

  it('counts mock birthdays from the member day, one more than UTC on a US evening', async () => {
    const chicago = await run('America/Chicago');
    const utc = await run(undefined);
    const bday = (list: typeof utc) => list.find((d) => d.type === 'birthday')!;
    const c = chicago.find((d) => d.title === bday(utc).title)!;
    expect(c.daysUntil).toBe(bday(utc).daysUntil + 1);
  });
});

void requestContext;
