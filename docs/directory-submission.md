# Directory submission: ChatGPT App Directory and Claude Connectors Directory

Goal: list `a2me-mcp-server` as an official app in ChatGPT and an official connector in Claude.
Production is live at `https://mcp.a2me.app/mcp` (Streamable HTTP, Scalekit OAuth, read-only,
16 tools, 4 ChatGPT widgets, 5 prompts) and is published to the MCP registry as
`io.github.Kinnectd/a2me-mcp-server`.

Last full re-check: **2026-12-04** (all 16 tools exercised against today's api; requirements of
both directories re-read from their current docs).

Status legend: ✅ done · ⏳ in progress · 🔴 founder step.

Credentials rule: the reviewer account's sign-in address, password and verification code are
**never** written in this repo or in GitHub issues. They go only into the directories' private
review fields (or, for Claude, a reply to the reviewer's email).

---

## 1. Why the earlier ChatGPT review could not succeed

1. **Sign-in sent a code to an inbox the reviewer can't open.** The OAuth front door is
   Scalekit's hosted login page (Google, Passkey, or email + **Continue**). Firebase and A2Me are
   not involved in that step. The email path is Scalekit's passwordless **Magic Link & OTP**
   method: it emails a magic link or code to the address typed. For the reviewer account that is a
   Kinnectd staff inbox. OpenAI's rule: the demo account "should work without MFA, email or SMS
   codes, magic links", and "2FA through an inaccessible account" is rejected.
2. **The grandmother test case failed in live mode.** kinnectd-api now labels relatives with
   neutral kinship (`parent`, `grandparent`, `sibling`) and gives a gendered word only when gender
   is on record. The server's aliases were keyed on gendered labels, so "my grandmother", "mom",
   "my sister" matched nobody. Fixed in #82 (dev); needs promotion to prod.
3. **The demo data went stale.** The September birthday and the October reunion are in the past,
   and "this week" posts are three months old.

## 2. The sign-in fix (founder, Scalekit dashboard, prod environment)

Scalekit has no email + password method, so "password only" is not available on Scalekit's hosted
page. (It would need the "Bring Your Own Auth" login page described in
kinnectd-strategy `docs/mcp/byo-login-design.md`, about 8 to 10 days of work, not built.)

Narrowest option available today: **Scalekit Test Users**, a per-address allowlist built for
exactly this case (Scalekit doc "Publish your MCP connector to Claude & ChatGPT"). Only the listed
addresses skip the email: Scalekit suppresses the email and accepts one static 6-digit code.
Everyone else signs in exactly as before. There is **no** environment-wide switch that removes the
code for everyone, short of BYO auth.

Constraint: an allowlisted address must contain `+sktest` before the `@`. The api maps the signed-in
email to an A2Me user by exact match, so that `+sktest` address must be the sign-in email of an
A2Me account in the reviewer family (see step 3 below).

### Turn it on (Kinnectd **Prod** environment; repeat on Dev to rehearse)

1. Scalekit dashboard → environment switcher → **Kinnectd Prod**.
2. **Auth methods → Magic link & OTP**: confirm it is enabled and that delivery is
   **Verification Code** or **Magic Link + Verification Code**. ("Magic Link" alone does not work
   with Test Users.) If it is Magic Link only, switch it to **Magic Link + Verification Code**:
   members still get their link, plus a code.
3. **Environment settings → Test users**: turn on **Enable test users**.
4. Add one address: the reviewer account's address with `+sktest` added before the `@`.
5. **Static confirmation code**: replace the default `424242` with a random 6-digit code. Click
   **Save**, then reload the page to confirm it stuck. A warning banner appears while this is on.
6. Pre-create the Scalekit user for that address with no invitation email (**Users** or
   **Organizations → [org] → Users → Create user**), so the reviewer lands on "enter code" and not
   on sign-up.
7. Verify: in a fresh Chrome profile, connect `https://mcp.a2me.app/mcp` in ChatGPT or Claude,
   type the `+sktest` address, enter the static code. **Auth logs** should show "Verification email
   suppressed (test user)" and "OTP verification successful (test user)".

### Turn it off after approval

- Both directories keep re-testing listed apps, and OpenAI removes apps whose demo account stops
  working. Recommended: **leave the one address allowlisted while listed**, and rotate the static
  code if it is ever shared beyond the review forms.
- To turn it off: **Environment settings → Test users** → turn off **Enable test users** →
  **Save** → reload. Turn it back on (same page; the address list is kept, re-check the code) before
  any re-review or version update.

## 3. Reviewer account and demo data (prod, created in the product, never seeded)

Rules: prod is never script-seeded; only the reviewer family's own accounts create data, through
the normal app; nothing is sent to anyone outside the reviewer family; fictional, store-safe
content. The exact click-list (with the persona names) is kept outside GitHub.

The `+sktest` sign-in address needs an A2Me account (founder decision):

- **Option A (recommended):** sign up a new reviewer-family member in the A2Me app with the
  `+sktest` address (its verification email reaches the same staff inbox), and join them to the
  reviewer family as the existing reviewer's sibling. The existing reviewer account and its App
  Store / Play credentials stay untouched. The family's posts, trip and events must include this
  member.
- Option B: change the existing reviewer account's sign-in email to the `+sktest` address and update
  the App Store and Play review credentials to match.
- Option C: an api-side alias (admin-managed, audited) mapping the `+sktest` address to the reviewer
  account. Needs a kinnectd-api change and release; not built.

What the test cases need (refresh within 3 days before submitting, and weekly while in review):

| Need                                                                                                                                                 | Why        | Tool                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------- |
| A family birthday 7 to 25 days after submission                                                                                                      | test 1     | `get_upcoming_family_dates`                        |
| 2 or 3 family events in the next 30 days, one within 14 days                                                                                         | tests 1, 3 | `get_upcoming_family_dates`, `whats_new`           |
| 2 or 3 family posts dated this week (family audience, visible to the reviewer)                                                                       | test 3     | `whats_new`, `get_recent_family_activity`          |
| Grandparent profile: interests + short bio filled in; gender on record (fictional persona)                                                           | test 2     | `get_message_context_for_person`                   |
| An upcoming trip (ending after review is likely done), with destination, the reviewer invited, one travel detail, 2 itinerary items made into events | test 4     | `get_trip_overview`                                |
| Lake posts by the reviewer's parent within the last 2 years (exist since Aug 2026); parent's gender on record                                        | test 5     | `search_family_memories`                           |
| A wish list for the grandparent, shared with family                                                                                                  | showcase   | `get_person_wishlist`                              |
| 2 or 3 story answers about the grandparent                                                                                                           | showcase   | `get_life_story`, `get_unanswered_story_questions` |

## 4. Test cases (ChatGPT needs exactly 5 positive + 3 negative)

Kept in `chatgpt-app-submission.json` (upload it in the dashboard). Positive:

1. "What birthdays and family events are coming up in the next 30 days?" → `get_upcoming_family_dates`
   (Upcoming family dates widget).
2. "Help me write a warm thank-you message to my grandmother based on what she likes." →
   `get_message_context_for_person`.
3. "Catch me up on what happened in my family this week and what's coming next." → `whats_new`.
4. "Show me the overview for our upcoming family trip, including who's coming and the itinerary." →
   `get_trip_overview`.
5. "Find family memories about the lake from my mom within the last two years." →
   `search_family_memories`.

Negative (no tool should run): send a text to grandma; today's tech news; change a sister's
birthday (read-only).

### Showcase / starter prompts (≤128 characters each; ChatGPT takes up to 3)

1. "When are the next birthdays in my family?"
2. "Help me write a birthday card for my grandmother using what she loves."
3. "Catch me up on my family this week."

More for the Claude listing and docs page: "What's on my grandmother's wish list?", "Tell me my
grandmother's life story.", "Who's coming on our family trip, and when do they arrive?", "What
story questions haven't been answered about me yet?"

## 5. Demo video script (about 2 minutes, record after the data refresh)

Record in a fresh Chrome profile (no old Scalekit cookie), screen only, voice-over optional.
Upload unlisted to the A2Me YouTube channel and check it plays signed out.

**Never show the reviewer address or the static code on screen.** Unlike an emailed code, the
static code keeps working while the address is allowlisted, and anyone with the link can watch.
Blur or cut the typing at 0:10 (or pause the recording while typing), then check the final video
frame by frame before uploading.

| Time | On screen                                                        | Say                                                                                                       |
| ---- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 0:00 | ChatGPT → Apps → A2Me → **Connect**                              | "A2Me keeps a family's story together. This app lets ChatGPT read your family on A2Me, read-only."        |
| 0:10 | Scalekit sign-in (address and code blurred or cut), then consent | "Sign in once with your A2Me account. The app can only read; it cannot post, message or change anything." |
| 0:25 | Prompt 1; the Upcoming family dates widget renders               | "Upcoming birthdays and family events, with month and day only, never birth years."                       |
| 0:45 | Prompt 2; ChatGPT drafts the message                             | "It knows who 'my grandmother' is and what she enjoys, so the message is personal."                       |
| 1:05 | Prompt 3; the activity summary                                   | "A quick catch-up on this week's family posts and what's coming next."                                    |
| 1:25 | Prompt 4; trip overview                                          | "Trips show who's coming and the itinerary."                                                              |
| 1:40 | Prompt 5; memory search results                                  | "And family memories are searchable."                                                                     |
| 1:55 | A2Me Settings → Connected apps (web)                             | "Members see every assistant connected to their account in Settings."                                     |

## 6. Screenshot shot-list

All from the reviewer account against prod, after the data refresh. PNG, at least 1000 px wide,
cropped to the app's response (no prompt in the image), light theme.

**ChatGPT** (widgets):

1. Upcoming family dates widget (prompt 1).
2. Your family roster widget ("Who is in my family?").
3. Family member profile card ("Tell me about my grandmother").
4. Recent family activity feed ("What's been happening in my family?").
5. A drafted birthday card using the grandparent's interests (text answer, prompt 2).

**Claude**: our widgets are ChatGPT Apps SDK widgets, so the Claude listing is a data-only
connector and carousel screenshots are not required. Optional set for the website and social posts:
upcoming dates answer, drafted message, trip overview.

## 7. Release notes (for this version)

> A2Me for ChatGPT lets you ask about your own family on A2Me: upcoming birthdays and events, who
> someone is to you, what's new this week, trip plans, life stories, wish lists and family
> memories, and get help writing cards and messages. It is read-only and privacy-redacted: it never
> returns email addresses, phone numbers, street addresses or birth years, and only covers your own
> family. This version understands everyday words like "mom", "grandma" and "my sister", asks which
> person you mean when more than one fits, and answers "this week" and "next month" date questions
> precisely.

## 8. Founder's remaining steps, in order

### Shared (do first)

1. 🔴 Approve promoting dev → main (includes #82), then release prod via `create-tag.yml`
   (environment `prod`). Check `https://mcp.a2me.app/mcp` still answers `GET` 405 and `POST` 401.
2. 🔴 Scalekit Prod: Test Users on, one `+sktest` address, random static code, pre-created user
   (section 2).
3. 🔴 Pick Option A, B or C for the `+sktest` A2Me account (section 3) and create it.
4. 🔴 Refresh the demo data (section 3 table; the click-list is in the handoff, not GitHub).
5. 🔴 Fresh Chrome profile: connect prod in ChatGPT and in Claude as the reviewer, run all 5 test
   prompts and the 3 starters, and check the 4 widgets render (not black boxes).

### ChatGPT App Directory

1. 🔴 platform.openai.com/plugins → A2Me → **Review status**, and the review email for the
   2026-08-28 submission. If a review is still active, cancel it (only one review per app) or reply
   to the rejection email.
2. 🔴 **MCPs** → the A2Me server → **Rescan** (picks up the prod deploy).
3. 🔴 Update the draft: upload `chatgpt-app-submission.json`; **Review details** → test account =
   the `+sktest` address, the static code as the "password", login URL `https://mcp.a2me.app/mcp`,
   and the sign-in instructions: "Choose Continue with email, type the address, enter the 6-digit
   code given here. No inbox access is needed."
4. 🔴 Demo video URL (section 5), release notes (section 7), screenshots (section 6), starter
   prompts (section 4). Listing URLs: website `https://a2me.app/features/ai-integration`, support
   `https://a2me.app/support`, privacy `https://a2me.app/privacy`, terms `https://a2me.app/terms`.
5. 🔴 **Submit for review** and complete the attestations.

### Claude Connectors Directory

Any paid Claude plan can submit (Pro, Max, Ultra, Team or Enterprise); a Team org is no longer
required. The listing belongs to the account or organization that submits, so submit from the one
that should own it long term.

1. 🔴 In Claude, add `https://mcp.a2me.app/mcp` as a custom connector, sign in as the reviewer, and
   call every tool once (the portal's Test & launch step asks you to confirm this).
2. 🔴 claude.ai/directory/manage → **Submit new** → **MCP connector**.
3. Connection: **Universal URL** `https://mcp.a2me.app/mcp`. Tools: sync; all 16 show as read-only.
4. Listing: name "A2Me", one-liner "Read-only family context from A2Me: birthdays, relationships,
   memories and trips, to help you write cards and messages.", description = section 7 text,
   categories Lifestyle / Productivity, docs `https://a2me.app/features/ai-integration`, privacy
   `https://a2me.app/privacy`, support `https://a2me.app/support`, icon `assets/app-icon-512.png`,
   slug `a2me` (permanent).
5. Use cases: reads data only; users need an A2Me account (free).
6. Company: Kinnectd LLC, `https://kinnectd.com`, primary contact.
7. Authentication: **Always required**; **OAuth sign-in**; leave the default client (Claude
   registers itself: prod Scalekit advertises CIMD with public clients, and DCR). Do not enter
   Anthropic-held credentials.
8. Data handling: our own API; no health data; no sponsored content.
9. Test & launch: confirm. Do **not** put credentials in the portal. If Anthropic escalates to
   Verified review, a reviewer emails for test access: reply with the reviewer sign-in instructions.
10. Compliance: all 7 acknowledgments → **Submit**. Track status at claude.ai/directory/manage;
    escalations `mcp-review@anthropic.com`.

## Reference

### Shared readiness

| Item                                                                                                                                         | Status       |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Remote Streamable HTTP over HTTPS, `GET /mcp` 405, `POST /mcp` 401 + `resource_metadata`                                                     | ✅           |
| Protected-resource metadata: issuer `https://kinnectd.scalekit.com/resources/res_131317420655641351`, scopes `family:read`, `offline_access` | ✅           |
| Authorization server: PKCE S256, DCR `registration_endpoint`, CIMD supported, `none` client auth, refresh tokens                             | ✅           |
| Every tool: `title`, `readOnlyHint`, `destructiveHint`, `openWorldHint`                                                                      | ✅           |
| Graceful errors; 403 shown as a permission message, never as empty data                                                                      | ✅           |
| Privacy redaction: no email/phone/address/birth year; quiet placeholders' birthdays hidden                                                   | ✅           |
| Privacy, terms, support, docs URLs (all 200)                                                                                                 | ✅           |
| Icon 64 px < 5 KB and 512 px                                                                                                                 | ✅ `assets/` |
| Reviewer sign-in without an inbox                                                                                                            | 🔴 section 2 |
| Fresh demo data                                                                                                                              | 🔴 section 3 |

### Data-handling answers

- Data accessed: read-only family context (names, relationship labels, month-day dates, activity
  summaries, trips, story answers, wish lists), scoped to the signed-in member's family.
- Never returned: email, phone, street address, birth year, financial or health data.
- Retention: no family data stored by the server; an append-only access log (time, tool, assistant,
  scopes) shown to members under Settings → Connected apps.
- Third parties: OAuth via Scalekit; no family data shared beyond the connected assistant.
- Training: not used for model training.

See [`submission-walkthrough.md`](submission-walkthrough.md) for the account-setup background.
