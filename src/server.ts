import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { config } from './config.js';
import { ApiHttpError, NO_ACCOUNT_CODE } from './client/a2me-api-client.js';

import { getFamilyMembers } from './tools/get-family-members.js';
import { getUpcomingFamilyDates } from './tools/get-upcoming-family-dates.js';
import { getRecentFamilyActivity } from './tools/get-recent-family-activity.js';
import { getPersonProfile } from './tools/get-person-profile.js';
import { getRelationshipBetweenPeople } from './tools/get-relationship-between-people.js';
import { getBirthdayCardContext } from './tools/get-birthday-card-context.js';
import { findFamilyMember } from './tools/find-family-member.js';
import { answerFamilyDateQuestion } from './tools/answer-family-date-question.js';
import { getMessageContextForPerson } from './tools/get-message-context-for-person.js';
import { getUpcomingEvents } from './tools/get-upcoming-events.js';
import { getTripOverview } from './tools/get-trip-overview.js';
import { getLifeStory } from './tools/get-life-story.js';
import { getUnansweredStoryQuestions } from './tools/get-unanswered-story-questions.js';
import { getPersonWishlist } from './tools/get-person-wishlist.js';
import { searchFamilyMemories } from './tools/search-family-memories.js';
import { getRelationshipDates } from './tools/get-relationship-dates.js';
import { whatsNew } from './tools/whats-new.js';
import {
  WIDGETS,
  widgetForTool,
  widgetHtml,
  widgetToolMeta,
  WIDGET_MIME_TYPE,
} from './widgets/registry.js';
import { registerPrompts } from './prompts/index.js';

/**
 * Runs a tool handler and turns any failure (A2Me API down, timeout, unexpected data)
 * into a friendly, non-technical `isError` result instead of leaking a raw exception —
 * the graceful-error-handling both directories require. The real cause is logged
 * server-side for debugging.
 */
export async function handle<T>(
  label: string,
  run: () => Promise<T>,
): Promise<T | { isError: true; content: { type: 'text'; text: string }[] }> {
  try {
    return await run();
  } catch (err) {
    console.error(`[tool ${label}] failed:`, err instanceof Error ? err.message : String(err));
    // Valid sign-in, but that email has no A2Me account in this environment (api answers 403
    // MCP_NO_ACCOUNT with a masked address). Say exactly that, not "couldn't be reached".
    if (err instanceof ApiHttpError && err.code === NO_ACCOUNT_CODE) {
      const who = err.maskedEmail ?? 'this email';
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: `There's no A2Me account for ${who} here. Sign in with the email you use for A2Me, or reconnect.`,
          },
        ],
      };
    }
    // The MCP layer accepted the token but a2me rejected it (revoked, user removed, identity
    // lookup failed). Say so plainly: a generic "try again" leaves the assistant retrying a dead
    // connection forever, which reads as the connector silently expiring.
    if (err instanceof ApiHttpError && err.status === 401) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: 'A2Me no longer recognizes this connection. Please disconnect and reconnect the A2Me connector (sign in again) to continue.',
          },
        ],
      };
    }
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: `Sorry — I couldn't reach A2Me to get your ${label} right now. Please try again in a moment.`,
        },
      ],
    };
  }
}

export function createServer(): McpServer {
  const server = new McpServer({
    name: config.serverName,
    version: config.serverVersion,
  });

  // ChatGPT Apps SDK: `_meta.openai/outputTemplate` links a tool to the `ui://` widget
  // that renders its structuredContent. Returns {} for tools without a widget.
  const uiMeta = (toolName: string): Record<string, unknown> => {
    const w = widgetForTool(toolName);
    return w ? widgetToolMeta(w) : {};
  };

  // Every tool in this server is read-only and reaches out to the external A2Me
  // API on behalf of the authenticated user, so all tools share these annotation
  // hints. Directory reviewers (Claude Connectors Directory, ChatGPT app
  // directory) require accurate `title` + `readOnlyHint`/`openWorldHint` on every
  // tool — missing/incorrect annotations are a leading cause of rejection.
  const readOnlyExternal = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  } as const;

  // Tool 1: Get family members
  server.registerTool(
    'get_family_members',
    {
      title: 'Get family members',
      description:
        "Returns the authenticated user's family members with relationship labels. Privacy-safe: no emails, phones, or full DOBs.",
      inputSchema: {},
      annotations: { title: 'Get family members', ...readOnlyExternal },
      _meta: uiMeta('get_family_members'),
    },
    async () => handle('family members', () => getFamilyMembers({})),
  );

  // Tool 2: Get upcoming family dates
  server.registerTool(
    'get_upcoming_family_dates',
    {
      title: 'Get upcoming family dates',
      description:
        'Returns upcoming birthdays, anniversaries, and family events. Dates shown as month-day only.',
      inputSchema: {
        daysAhead: z
          .number()
          .min(1)
          .max(365)
          .optional()
          .describe('Days to look ahead (default: 30)'),
      },
      annotations: { title: 'Get upcoming family dates', ...readOnlyExternal },
      _meta: uiMeta('get_upcoming_family_dates'),
    },
    async (input) =>
      handle('upcoming family dates', () =>
        getUpcomingFamilyDates({ daysAhead: input.daysAhead ?? 30 }),
      ),
  );

  // Tool 3: Get recent family activity
  server.registerTool(
    'get_recent_family_activity',
    {
      title: 'Get recent family activity',
      description:
        'Returns recent family activity (posts, photos, videos, birthday cards, events).',
      inputSchema: {
        sinceHours: z
          .number()
          .min(1)
          .max(720)
          .optional()
          .describe('Hours to look back (default: 72)'),
        limit: z.number().min(1).max(100).optional().describe('Max results (default: 20)'),
      },
      annotations: { title: 'Get recent family activity', ...readOnlyExternal },
      _meta: uiMeta('get_recent_family_activity'),
    },
    async (input) =>
      handle('recent family activity', () =>
        getRecentFamilyActivity({ sinceHours: input.sinceHours ?? 72, limit: input.limit ?? 20 }),
      ),
  );

  // Tool 4: Get person profile
  server.registerTool(
    'get_person_profile',
    {
      title: 'Get person profile',
      description:
        "Returns a family member's profile with interests and recent activity. No private contact info.",
      inputSchema: { personId: z.string().min(1).describe('The person ID to look up') },
      annotations: { title: 'Get person profile', ...readOnlyExternal },
      _meta: uiMeta('get_person_profile'),
    },
    async (input) => handle('person profile', () => getPersonProfile({ personId: input.personId })),
  );

  // Tool 5: Get relationship between people
  server.registerTool(
    'get_relationship_between_people',
    {
      title: 'Get relationship between people',
      description: 'Returns the relationship between two family members in the family graph.',
      inputSchema: {
        personAId: z.string().min(1).describe('First person ID'),
        personBId: z.string().min(1).describe('Second person ID'),
      },
      annotations: { title: 'Get relationship between people', ...readOnlyExternal },
    },
    async (input) =>
      handle('relationship', () =>
        getRelationshipBetweenPeople({ personAId: input.personAId, personBId: input.personBId }),
      ),
  );

  // Tool 6: Get birthday card context
  server.registerTool(
    'get_birthday_card_context',
    {
      title: 'Get birthday card context',
      description:
        "Returns context for writing a birthday card — recipient's interests, memories, and tone suggestions.",
      inputSchema: {
        personId: z.string().min(1).describe('Person ID of the birthday card recipient'),
      },
      annotations: { title: 'Get birthday card context', ...readOnlyExternal },
    },
    async (input) =>
      handle('birthday card context', () => getBirthdayCardContext({ personId: input.personId })),
  );

  // Tool 7: Find family member
  server.registerTool(
    'find_family_member',
    {
      title: 'Find family member',
      description:
        'Searches for a family member by name or relationship. Supports "my grandmother", "mom", "Sarah".',
      inputSchema: {
        query: z
          .string()
          .min(1)
          .describe('Name, relationship, or natural reference (e.g., "Sarah", "my grandmother")'),
      },
      annotations: { title: 'Find family member', ...readOnlyExternal },
    },
    async (input) => handle('search', () => findFamilyMember({ query: input.query })),
  );

  // Tool 8: Answer family date question
  server.registerTool(
    'answer_family_date_question',
    {
      title: 'Answer family date question',
      description:
        'Answers natural language questions about family dates like "When is mom\'s birthday?"',
      inputSchema: {
        question: z.string().min(1).describe('Natural language question about family dates'),
      },
      annotations: { title: 'Answer family date question', ...readOnlyExternal },
    },
    async (input) =>
      handle('date answer', () => answerFamilyDateQuestion({ question: input.question })),
  );

  // Relationship dates (kinnectd-strategy#372): marriage, together-since, engagement, how long.
  server.registerTool(
    'get_relationship_dates',
    {
      title: 'Get relationship dates',
      description:
        'Relationship dates for a family member or a couple (together since, engaged, married, ended, how long) using only dates on record. Answers "when did my parents get married?" and "how long have X and Y been together?".',
      inputSchema: {
        personName: z.string().min(1).describe('A family member, e.g. "mom" or "Sarah"'),
        otherPersonName: z.string().min(1).optional().describe('Optional partner, to ask about one couple'),
      },
      annotations: { title: 'Get relationship dates', ...readOnlyExternal },
    },
    async (input) =>
      handle('relationship dates', () =>
        getRelationshipDates({ personName: input.personName, otherPersonName: input.otherPersonName }),
      ),
  );

  // Tool 9: Get message context for person
  server.registerTool(
    'get_message_context_for_person',
    {
      title: 'Get message context for person',
      description:
        'Returns context for writing a message to a family member with suggestions and privacy notes.',
      inputSchema: {
        personReference: z
          .string()
          .min(1)
          .describe('Who the message is for (name or relationship)'),
        occasion: z.string().optional().describe('Occasion (e.g., "birthday", "thank you")'),
        tone: z.string().optional().describe('Desired tone (e.g., "warm", "funny", "formal")'),
      },
      annotations: { title: 'Get message context for person', ...readOnlyExternal },
    },
    async (input) =>
      handle('message context', () =>
        getMessageContextForPerson({
          personReference: input.personReference,
          occasion: input.occasion,
          tone: input.tone,
        }),
      ),
  );

  // Tool 10: Get upcoming events
  server.registerTool(
    'get_upcoming_events',
    {
      title: 'Get upcoming events',
      description:
        "Upcoming events the user is invited to or hosting, with dates and their RSVP status. Use for questions like 'what's coming up' or 'when is the reunion'.",
      inputSchema: {
        limit: z.number().min(1).max(10).optional().describe('Max events to return (default: 5)'),
      },
      annotations: { title: 'Get upcoming events', ...readOnlyExternal },
    },
    async (input) =>
      handle('upcoming events', () => getUpcomingEvents({ limit: input.limit ?? 5 })),
  );

  // Tool 11: Get trip overview
  server.registerTool(
    'get_trip_overview',
    {
      title: 'Get trip overview',
      description:
        "Everything about a family trip in one view: dates, destination, who's coming (with RSVP and pending invites), each person's travel details (flights and lodging — e.g. 'when does Marcia land'), and the itinerary of linked events.",
      inputSchema: {
        tripName: z
          .string()
          .min(1)
          .optional()
          .describe('Trip name (fuzzy). Omit to use the only upcoming trip.'),
      },
      annotations: { title: 'Get trip overview', ...readOnlyExternal },
    },
    async (input) => handle('trip overview', () => getTripOverview({ tripName: input.tripName })),
  );

  // Tool 12: Get life story
  server.registerTool(
    'get_life_story',
    {
      title: 'Get life story',
      description:
        "The written life story (biography chapters) of a family member, built from family memories. Use for 'tell me about grandma's childhood', writing toasts/speeches/eulogies, or family history questions.",
      inputSchema: {
        personName: z
          .string()
          .min(1)
          .describe('Family member name or relationship (fuzzy), or "me"'),
      },
      annotations: { title: 'Get life story', ...readOnlyExternal },
    },
    async (input) => handle('life story', () => getLifeStory({ personName: input.personName })),
  );

  // Tool 13: Get unanswered story questions
  server.registerTool(
    'get_unanswered_story_questions',
    {
      title: 'Get unanswered story questions',
      description:
        "Story questions about a family member that nobody has answered yet — perfect for 'what should I ask Grandpa when I visit' interview prep.",
      inputSchema: {
        personName: z
          .string()
          .min(1)
          .describe('Family member name or relationship (fuzzy), or "me"'),
      },
      annotations: { title: 'Get unanswered story questions', ...readOnlyExternal },
    },
    async (input) =>
      handle('story questions', () =>
        getUnansweredStoryQuestions({ personName: input.personName }),
      ),
  );

  // Tool 14: Get person wishlist
  server.registerTool(
    'get_person_wishlist',
    {
      title: 'Get person wishlist',
      description: "A family member's wishlist — for gift ideas and birthday/holiday planning.",
      inputSchema: {
        personName: z.string().min(1).describe('Family member name or relationship (fuzzy)'),
      },
      annotations: { title: 'Get person wishlist', ...readOnlyExternal },
    },
    async (input) => handle('wishlist', () => getPersonWishlist({ personName: input.personName })),
  );

  // Tool 15: Search family memories
  server.registerTool(
    'search_family_memories',
    {
      title: 'Search family memories',
      description:
        "Search recent family posts and memories by keyword, optionally filtered to one person or a time window. Use for 'what did we do last summer' or 'find the post about the lake trip'.",
      inputSchema: {
        query: z.string().min(1).describe('Keywords to search for'),
        personName: z
          .string()
          .min(1)
          .optional()
          .describe('Optionally restrict to posts by this family member (fuzzy name)'),
        sinceDays: z
          .number()
          .min(1)
          .max(3650)
          .optional()
          .describe('Days back to search (default: 365)'),
      },
      annotations: { title: 'Search family memories', ...readOnlyExternal },
    },
    async (input) =>
      handle('memory search', () =>
        searchFamilyMemories({
          query: input.query,
          personName: input.personName,
          sinceDays: input.sinceDays ?? 365,
        }),
      ),
  );

  // Tool 16: What's new
  server.registerTool(
    'whats_new',
    {
      title: "What's new",
      description:
        "A catch-up summary of what happened in the user's family recently plus what's coming up. Use when the user asks 'what did I miss' or 'catch me up'.",
      inputSchema: {
        sinceDays: z
          .number()
          .min(1)
          .max(31)
          .optional()
          .describe('Days back to summarize (default: 7)'),
      },
      annotations: { title: "What's new", ...readOnlyExternal },
    },
    async (input) => handle('family catch-up', () => whatsNew({ sinceDays: input.sinceDays ?? 7 })),
  );

  // ChatGPT Apps SDK widget templates. Each is a `ui://` resource whose body is the
  // `text/html+skybridge` document ChatGPT loads in an iframe; the referenced bundle
  // renders the paired tool's structuredContent. Harmless to other MCP clients, which
  // simply ignore resources they don't request.
  for (const w of WIDGETS) {
    server.registerResource(
      w.asset,
      w.templateUri,
      { title: w.title, mimeType: WIDGET_MIME_TYPE, _meta: widgetToolMeta(w) },
      async () => ({
        contents: [
          {
            uri: w.templateUri,
            mimeType: WIDGET_MIME_TYPE,
            text: widgetHtml(w),
            _meta: widgetToolMeta(w),
          },
        ],
      }),
    );
  }

  // One-click starting points (Claude connector commands / ChatGPT suggestions).
  registerPrompts(server);

  return server;
}

export async function startServer(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`A2Me MCP Server v${config.serverVersion} running on stdio`);
}
