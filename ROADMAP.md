# a2me-mcp-server — Roadmap to production

> Goal: let an a2me user connect their account to **Claude / ChatGPT** once and use a2me from
> inside the assistant. End-state direction (decided): **hosted remote MCP server with an OAuth
> "Connect a2me" flow**, **read-only** for v1 (write actions follow in a later phase).

This server starts as a spike with mocked auth + mocked data. The plan below turns it real in
reviewable increments. `config.useMock` (default `true`) keeps the spike runnable offline; flip
`A2ME_USE_MOCK=false` to exercise the live integration as methods get wired.

## Tool → real kinnectd-api endpoint map

Base path is `/api` (the servlet context). All calls send `Authorization: Bearer <token>` and are
scoped server-side to the caller's family — we never pass another user's id to fetch their data.

| Tool / client method                                                         | Real endpoint                                                                | Notes                                                                                                                           |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `getFamilyMembers` ✅ wired                                                  | `GET /me/v2/family?includeLabels=true`                                       | `GetFamilyResponseDTO { members:[{ user:UserDTO, up, down, neutralLabel, genderedLabel }] }`. Birthday rendered month-day only. |
| `getUpcomingDates`                                                           | family birthdays (above) + `GET /events?timing=UPCOMING&page=0&size=…`       | `Page<EventDTO>`; merge with derived birthdays.                                                                                 |
| `getRecentActivity`                                                          | `GET /posts/feed?page=0&size=N`                                              | `Page<PostDTO>`; filter by `createdAt` client-side.                                                                             |
| `getPersonProfile`                                                           | family member (above) + `GET /posts/users/{userId}`                          | Compose; redact contact info.                                                                                                   |
| `getRelationshipBetween`                                                     | derive from the labeled family list                                          | `up`/`down` + `neutralLabel` already encode the relationship — no extra call.                                                   |
| `getBirthdayCardContext`                                                     | `getPersonProfile` + recent activity for that person                         | Pure composition.                                                                                                               |
| `findFamilyMember`, `answerFamilyDateQuestion`, `getMessageContextForPerson` | resolvers over the above                                                     | No new endpoints.                                                                                                               |
| `getUpcomingEvents`                                                          | `GET /events?timing=UPCOMING&page=0&size=N` + `GET /me`                      | RSVP status/counts derived from the EventDTO guest list — no per-event calls.                                                   |
| `getMyTrips` / `getTripOverview`                                             | `GET /trips/mine`, `/trips/{id}` + `/roster` + `/travel-details` + `/events` | Pending-invite emails masked. ⚠ needs MCP allowlist expansion (below).                                                          |
| `getLifeStory`                                                               | `GET /story/{userId}/life-story` → fallback `GET /story/{userId}/answers`    | Answers endpoint is an unpaged list — recency-sorted + capped client-side. ⚠ allowlist.                                         |
| `getUnansweredStoryQuestions`                                                | `GET /story/questions?subjectId=…` + `GET /story/{userId}/progress`          | `/story/questions` already returns only the next _unanswered_ batch (≤5). ⚠ allowlist.                                          |
| `getPersonWishlists`                                                         | `GET /wishlists/users/{userId}` + `GET /wishlists/{id}` (≤3)                 | List endpoint is summaries-only; items come from per-wishlist detail. ⚠ allowlist.                                              |
| `getFeedPosts` (search_family_memories)                                      | `GET /posts/feed?page=0..1&size=50` (≤100 posts)                             | Client-side keyword filter; server-side search is a future upgrade.                                                             |
| `getPartnerships` (get_relationship_dates)                                   | `GET /users/partners?userId={userId}`                                        | Dates + precision + facts (kinnectd-strategy#372, api#1910). The api applies relationship privacy; nothing the api omits is shown, nothing is estimated. ⚠ add `/users/partners` to the MCP read-only allowlist. |
| `whats_new`                                                                  | composition of `getRecentActivity` + `getUpcomingDates`                      | No new endpoints.                                                                                                               |

Most tools are resolvers over **three primitives**: family list, upcoming events, recent feed.
Wiring those three real lights up nearly everything.

> **⚠ kinnectd-api allowlist:** `McpTokenAuthenticationFilter.READ_ONLY_PATHS` currently permits
> only `/me`, `/me/v2/family`, `/posts/feed`, `/posts/users/*`, `/events`. The trips
> (`/trips/mine`, `/trips/*`), story (`/story/**`), and wishlist (`/wishlists/**`) endpoints used
> by the newer tools need to be added there (GET-only) before those tools work with live MCP
> tokens — until then they return a friendly error in live mode. Mock mode is unaffected.

## Phases

**Phase 0 — Real read-only data (in progress).** Replace the mock client method-by-method with the
endpoints above; transform DTOs → MCP types; keep `useMock` fallback + tests green. Validate
against the dev API with a real bearer token. _Auth-agnostic — works with any valid token, so none
of this is wasted regardless of the auth decision._

**Phase 1 — Remote transport + hosting.** Add the MCP **Streamable HTTP** transport alongside
stdio; containerize (Dockerfile exists) and deploy to **Cloud Run (dev)**. Still bearer-protected
(same `Authorization: Bearer` path). This makes the server reachable by a remote MCP client.

**Phase 2 — OAuth "Connect a2me" (the end-state unlock).** Implement the MCP OAuth flow so
Claude/ChatGPT can do a one-click connect:

- MCP server advertises `/.well-known/oauth-protected-resource` (+ authorization-server metadata).
- An a2me **authorization server** authenticates the user (via Firebase login) and issues a
  scoped, refreshable access token; the MCP server validates it.
- Ideally support Dynamic Client Registration so any MCP client can register.

**Phase 3 — Trust & control.** "Connected apps" settings UI (list + revoke), per-token scopes,
rate limiting, and audit logging of MCP access (reuse the AdminActivityLog pattern).

**Phase 4 (later) — Write actions.** Add tools to post, RSVP, and send messages — only after the
auth model is locked down (posting on someone's behalf needs the scoping + moderation story).

## Open design decisions (need Byron) before Phase 2

1. ✅ **Where does the OAuth authorization server live? — DECIDED:** vendor-agnostic seam + a
   managed MCP-auth provider (federated to Firebase) for v1, swap to a self-hosted AS later. Full
   architecture in [docs/auth-design.md](docs/auth-design.md).
2. **Token format & lifetime** — opaque + introspection vs. signed JWT the MCP server validates
   offline; access-token TTL + refresh policy.
3. **Scopes** — start with a single read-only `family:read` scope; expand for Phase 4 writes.
4. **Distribution** — list in the Claude/ChatGPT MCP directories, or share a connect URL?

## Status

- ✅ Decisions recorded (hosted remote + OAuth; read-only v1).
- ✅ `getFamilyMembers` wired to the real `/me/v2/family` shape (behind `useMock`).
- ⏳ Phase 0: wire upcoming-dates, recent-activity, person-profile.
- ⏳ Phase 1+: transport, hosting, OAuth.
