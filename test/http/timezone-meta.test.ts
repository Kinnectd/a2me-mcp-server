import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TokenVerifier } from '../../src/auth/token-verifier.js';

/** `_meta['openai/userLocation'].timezone` on a tools/call decides which calendar day an event is on. */
describe('request _meta timezone (E2E through the MCP app)', () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function callUpcoming(meta?: Record<string, unknown>) {
    vi.stubEnv('A2ME_USE_MOCK', 'false');
    vi.resetModules();
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        const json = (b: unknown) =>
          new Response(JSON.stringify(b), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        if (u.includes('/me/v2/family')) return json({ viewerUserId: 'u', members: [] });
        if (u.includes('/events')) {
          return json({
            content: [
              {
                id: 'e1',
                title: "New Year's Eve game night",
                startTime: '2030-12-31T01:00:00Z', // 7 PM Dec 30 in Chicago, Dec 31 in UTC
                owner: { id: 'p1', username: 'j', fullName: 'J' },
              },
            ],
          });
        }
        return realFetch(url as RequestInfo, init);
      }),
    );
    // Fake only Date so the "now" is fixed; timers/IO stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-12-10T21:00:00Z')); // Dec 10 in both zones

    const { createHttpApp } = await import('../../src/http/http-server.js');
    const verifier: TokenVerifier = {
      name: 'test',
      verify: async () => ({ token: 'tok', scopes: ['family:read'] }),
    };
    const app = createHttpApp(verifier);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const { port } = server!.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer b',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_upcoming_family_dates', arguments: { daysAhead: 60 }, _meta: meta },
      }),
    });
    const text = await res.text();
    const dataLine = text.split('\n').find((l) => l.startsWith('data:')) ?? text;
    const rpc = JSON.parse(dataLine.replace(/^data:\s*/, ''));
    const sc = rpc.result.structuredContent ?? JSON.parse(rpc.result.content[0].text);
    return sc.upcomingDates as Array<{ date: string; daysUntil: number }>;
  }

  it('uses the Chicago calendar day when openai/userLocation.timezone is set', async () => {
    const [e] = await callUpcoming({ 'openai/userLocation': { timezone: 'America/Chicago' } });
    expect(e.date).toBe('12-30');
    expect(e.daysUntil).toBe(20);
  });

  it('uses UTC without it', async () => {
    const [e] = await callUpcoming();
    expect(e.date).toBe('12-31');
    expect(e.daysUntil).toBe(21);
  });
});
