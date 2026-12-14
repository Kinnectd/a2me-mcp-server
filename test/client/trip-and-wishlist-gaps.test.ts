import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const member = (id: string, name: string) => ({
  userId: id,
  firstName: name.split(' ')[0],
  lastName: null,
  fullName: name,
  username: id,
  avatarUrl: null,
});

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('A2MeApiClient.getTripOverview (live path)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('A2ME_USE_MOCK', 'false');
    vi.stubEnv('A2ME_API_URL', 'http://test.local/api');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function stubTrip(routes: Record<string, unknown>) {
    const fetchMock = vi.fn(async (url: string) => {
      const path = url.replace('http://test.local/api', '');
      if (path in routes) return json(routes[path]);
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  const trip = {
    id: 't1',
    title: 'Miller Ski Weekend',
    description: null,
    startDate: '2027-01-22',
    endDate: '2027-01-25',
    status: 'PLANNING',
    locationName: 'Breckenridge',
    myRole: 'OWNER',
    participantCount: 2,
  };

  it('includes stays, legs and shared activities without addresses, links or notes on stays', async () => {
    stubTrip({
      '/trips/t1': trip,
      '/trips/t1/roster': {
        participants: [
          { member: member('c', 'Casey Miller'), role: 'OWNER', rsvpStatus: 'ATTENDING' },
          { member: member('j', 'Jordan Alex Miller'), role: 'GUEST', rsvpStatus: 'INVITED' },
        ],
        pendingInvites: [],
      },
      '/trips/t1/travel-details': [],
      '/trips/t1/events': [],
      '/trips/t1/travel': [
        {
          member: member('c', 'Casey Miller'),
          segments: [
            {
              mode: 'DRIVE',
              status: 'PLANNED',
              carrier: null,
              serviceNumber: null,
              fromPlace: 'Denver',
              toPlace: 'Breckenridge',
              fromZone: 'America/Denver',
              toZone: 'America/Denver',
              departAt: '2027-01-22T16:00:00Z',
              arriveAt: null,
              note: 'confirmation ABC123',
            },
          ],
          stays: [
            {
              lodgingType: 'RENTAL',
              status: 'BOOKED',
              name: 'Slopeside cabin on Ski Hill Road',
              checkIn: '2027-01-22',
              checkOut: '2027-01-25',
              url: 'https://airbnb.example/rooms/1',
              note: 'door code 1234',
            },
          ],
        },
      ],
      '/trips/t1/activities': [
        {
          title: 'Family dinner at the lodge',
          startsAt: '2027-01-23T18:30:00Z',
          zone: 'America/Denver',
          note: 'Reservation under Miller',
          createdBy: member('c', 'Casey Miller'),
          goingCount: 1,
          maybeCount: 0,
          cantCount: 0,
          attendees: [{ member: member('c', 'Casey Miller'), status: 'GOING' }],
        },
        {
          title: 'Ski lesson for Tommy',
          startsAt: '2027-01-23T09:00:00Z',
          zone: 'America/Denver',
          note: null,
          createdBy: member('c', 'Casey Miller'),
          goingCount: 0,
          maybeCount: 0,
          cantCount: 0,
          attendees: [],
        },
      ],
    });
    const { A2MeApiClient } = await import('../../src/client/a2me-api-client.js');
    const overview = await new A2MeApiClient('http://test.local/api', 'tok').getTripOverview('t1');

    expect(overview?.stays).toEqual([
      {
        displayName: 'Casey Miller',
        name: 'Slopeside cabin on Ski Hill Road',
        lodgingType: 'RENTAL',
        status: 'BOOKED',
        checkIn: '2027-01-22',
        checkOut: '2027-01-25',
      },
    ]);
    expect(overview?.travelLegs[0]).toMatchObject({
      mode: 'DRIVE',
      from: 'Denver',
      to: 'Breckenridge',
    });
    // sorted by start time
    expect(overview?.activities.map((a) => a.title)).toEqual([
      'Ski lesson for Tommy',
      'Family dinner at the lodge',
    ]);
    expect(overview?.activities[1].note).toBe('Reservation under Miller');
    const serialized = JSON.stringify(overview);
    expect(serialized).not.toContain('airbnb');
    expect(serialized).not.toContain('door code');
    expect(serialized).not.toContain('ABC123');
  });

  it('still returns legacy travel details and empty new sections when the new endpoints fail', async () => {
    stubTrip({
      '/trips/t1': trip,
      '/trips/t1/roster': { participants: [], pendingInvites: [] },
      '/trips/t1/travel-details': [
        {
          member: member('c', 'Casey Miller'),
          arrivalFlightNumber: 'UA1',
          arrivalAirline: 'United',
          arrivalOrigin: 'DEN',
          arrivalDestination: 'EGE',
          arrivalDepartsAt: null,
          arrivalArrivesAt: null,
          departureFlightNumber: null,
          departureAirline: null,
          departureOrigin: null,
          departureDestination: null,
          departureDepartsAt: null,
          departureArrivesAt: null,
          lodgingName: 'Old lodge',
          notes: null,
        },
      ],
      '/trips/t1/events': [],
    });
    const { A2MeApiClient } = await import('../../src/client/a2me-api-client.js');
    const overview = await new A2MeApiClient('http://test.local/api', 'tok').getTripOverview('t1');
    expect(overview?.travelDetails[0].lodging).toBe('Old lodge');
    expect(overview?.stays).toEqual([]);
    expect(overview?.activities).toEqual([]);
  });

  it('lists every participant the API returns, including managed children, with RSVP state', async () => {
    stubTrip({
      '/trips/t1': trip,
      '/trips/t1/roster': {
        participants: [
          { member: member('c', 'Casey Miller'), role: 'OWNER', rsvpStatus: 'ATTENDING' },
          { member: member('s', 'Sofia Elena Miller'), role: 'GUEST', rsvpStatus: 'INVITED' },
          { member: member('t', 'Tommy Miller'), role: 'GUEST', rsvpStatus: 'INVITED' },
        ],
        pendingInvites: [],
      },
    });
    const { A2MeApiClient } = await import('../../src/client/a2me-api-client.js');
    const overview = await new A2MeApiClient('http://test.local/api', 'tok').getTripOverview('t1');
    expect(overview?.roster.map((r) => [r.displayName, r.rsvpStatus])).toEqual([
      ['Casey Miller', 'ATTENDING'],
      ['Sofia Elena Miller', 'INVITED'],
      ['Tommy Miller', 'INVITED'],
    ]);
    expect(overview?.trip.participantCount).toBe(2);
  });
});

describe('trip place redaction', () => {
  it('drops street addresses from leg endpoints and stay names but keeps city and airports', async () => {
    vi.resetModules();
    vi.stubEnv('A2ME_USE_MOCK', 'false');
    const seg = (fromPlace: string, toPlace: string) => ({
      mode: 'DRIVE',
      status: 'PLANNED',
      carrier: null,
      serviceNumber: null,
      fromPlace,
      toPlace,
      fromZone: null,
      toZone: null,
      departAt: null,
      arriveAt: null,
    });
    vi.stubGlobal('fetch', async (url: string) => {
      const path = String(url).replace('http://test.local/api', '');
      const routes: Record<string, unknown> = {
        '/trips/t1': {
          id: 't1',
          title: 'T',
          description: null,
          startDate: '2027-01-01',
          endDate: '2027-01-02',
          status: 'PLANNING',
          locationName: null,
          myRole: 'OWNER',
        },
        '/trips/t1/travel': [
          {
            member: member('c', 'Casey Miller'),
            segments: [
              seg('123 Example Street, Denver, CO', 'DEN'),
              seg('45 Oak Ave', 'Breckenridge'),
            ],
            stays: [
              {
                lodgingType: 'RENTAL',
                status: null,
                name: '88 Ski Hill Road, Breckenridge',
                checkIn: null,
                checkOut: null,
              },
            ],
          },
        ],
      };
      return path in routes ? json(routes[path]) : new Response('{}', { status: 404 });
    });
    const { A2MeApiClient } = await import('../../src/client/a2me-api-client.js');
    const o = await new A2MeApiClient('http://test.local/api', 'tok').getTripOverview('t1');
    expect(o?.travelLegs.map((l) => [l.from, l.to])).toEqual([
      ['Denver, CO', 'DEN'],
      [null, 'Breckenridge'],
    ]);
    expect(o?.stays[0].name).toBe('Breckenridge');
    expect(JSON.stringify(o)).not.toMatch(/Example Street|Oak Ave|Ski Hill/);
    vi.unstubAllEnvs();
  });
});

describe('free-text redaction helpers', () => {
  it('redacts international and suffix-variant street addresses from places', async () => {
    const { redactPlace } = await import('../../src/client/a2me-api-client.js');
    expect(redactPlace('123 Example Terrace, Denver, CO')).toBe('Denver, CO');
    expect(redactPlace('Hauptstraße 12, Berlin')).toBe('Berlin');
    expect(redactPlace('Tahoe Pines Cabin #4')).toBe('Tahoe Pines Cabin #4');
    expect(redactPlace('DEN')).toBe('DEN');
    expect(redactPlace(null)).toBeNull();
  });

  it('does not mangle ordinary words that end in a street suffix', async () => {
    const { redactText } = await import('../../src/client/a2me-api-client.js');
    expect(redactText('Breakfast 10:00 on August 12. Bring layers.')).toBe(
      'Breakfast 10:00 on August 12. Bring layers.',
    );
  });

  it('scrubs addresses, phones and emails from activity notes', async () => {
    const { redactText } = await import('../../src/client/a2me-api-client.js');
    const out = redactText(
      'Meet at 123 Example Street; call +1-202-555-0147 or a@b.com. Bring layers.',
    );
    expect(out).toBe('Meet at [redacted]; call [redacted] or [redacted]. Bring layers.');
  });
});

describe('toWishlistItems', () => {
  it('flags Most wanted (priority >= 4) items and passes price text through unchanged', async () => {
    const { toWishlistItems } = await import('../../src/client/a2me-api-client.js');
    const base = { description: null, url: null, notes: null };
    const items = toWishlistItems(
      {
        view: 'GIVER',
        title: 'Ski',
        description: null,
        items: [
          {
            ...base,
            name: 'Waterproof ski gloves',
            priceEstimate: '40',
            priority: 5,
            remainingQuantity: 1,
          },
          { ...base, name: 'Goggles', priceEstimate: '$80', priority: 2, remainingQuantity: 1 },
          { ...base, name: 'Legacy', priceEstimate: null },
        ],
      },
      false,
    );
    expect(items.map((i) => i.mostWanted)).toEqual([true, false, false]);
    expect(items[0].priceEstimate).toBe('40');
  });
});

describe('server tool registration', () => {
  it('advertises the full trip and wishlist descriptions via tools/list', async () => {
    vi.resetModules();
    const { createServer } = await import('../../src/server.js');
    const { getTripOverviewToolDefinition } = await import('../../src/tools/get-trip-overview.js');
    const { getPersonWishlistToolDefinition } =
      await import('../../src/tools/get-person-wishlist.js');
    const registered = (
      createServer() as unknown as { _registeredTools: Record<string, { description?: string }> }
    )._registeredTools;
    expect(registered['get_trip_overview'].description).toBe(
      getTripOverviewToolDefinition.description,
    );
    expect(registered['get_person_wishlist'].description).toBe(
      getPersonWishlistToolDefinition.description,
    );
  });
});
