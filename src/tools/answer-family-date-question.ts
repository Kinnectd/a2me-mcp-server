import { z } from 'zod';
import { requireAuth } from '../auth/auth-context.js';
import { A2MeApiClient } from '../client/a2me-api-client.js';
import { config } from '../config.js';
import { kinshipScore } from '../resolver/family-context-resolver.js';

export const answerFamilyDateQuestionSchema = z.object({
  question: z.string().min(1),
});

export async function answerFamilyDateQuestion(
  input: z.infer<typeof answerFamilyDateQuestionSchema>,
) {
  const auth = requireAuth();
  const client = new A2MeApiClient(config.a2meApiUrl, config.a2meAuthToken);
  const allDates = await client.getUpcomingDates(auth.userId, 365);

  const question = input.question.toLowerCase();
  const words = question.match(/[a-z]+(?:[-'][a-z]+)*/g) ?? [];
  const wordSet = new Set(words.map((w) => w.replace(/'s$/, '')));

  // Who is the question about? A first name ("Jan's birthday") or an everyday kinship word
  // ("mom", "grandma") — matched as whole words, so a name like "Al" never matches "all".
  const members = await client.getFamilyMembersDetailed(auth.userId);
  let personIds: Set<string> | null = null;
  const byName = members.filter((m) => {
    const first = m.displayName.split(' ')[0]?.toLowerCase();
    return !!first && first.length > 1 && wordSet.has(first);
  });
  if (byName.length > 0) {
    personIds = new Set(byName.map((m) => m.personId));
  } else {
    for (const w of wordSet) {
      const kin = members.filter((m) => kinshipScore(m, w) > 0);
      if (kin.length > 0) {
        // When gender is on record, prefer the people it agrees with; otherwise every candidate.
        const top = Math.max(...kin.map((m) => kinshipScore(m, w)));
        personIds = new Set(kin.filter((m) => kinshipScore(m, w) === top).map((m) => m.personId));
        break;
      }
    }
  }

  let relevantDates = personIds
    ? allDates.filter((d) => d.relatedPersonIds.some((id) => personIds!.has(id)))
    : allDates;

  // Check if asking about a type
  if (question.includes('birthday')) {
    relevantDates = relevantDates.filter((d) => d.type === 'birthday');
  } else if (question.includes('anniversar')) {
    relevantDates = relevantDates.filter((d) => d.type === 'anniversary');
  } else if (question.includes('event')) {
    relevantDates = relevantDates.filter((d) => d.type === 'event');
  }

  // Time window ("this week", "next month", ...). Dates are month-day; daysUntil is from today.
  const now = new Date();
  const monthOf = (d: { date: string }) => parseInt(d.date.slice(0, 2), 10);
  const thisMonth = now.getUTCMonth() + 1;
  const nextMonth = (thisMonth % 12) + 1;
  let window: string | null = null;
  if (/\bthis week\b/.test(question)) {
    window = 'this week';
    relevantDates = relevantDates.filter((d) => d.daysUntil <= 7);
  } else if (/\bnext week\b/.test(question)) {
    window = 'next week';
    relevantDates = relevantDates.filter((d) => d.daysUntil > 7 && d.daysUntil <= 14);
  } else if (/\bthis month\b/.test(question)) {
    window = 'this month';
    relevantDates = relevantDates.filter((d) => monthOf(d) === thisMonth && d.daysUntil <= 31);
  } else if (/\bnext month\b/.test(question)) {
    window = 'next month';
    relevantDates = relevantDates.filter((d) => monthOf(d) === nextMonth && d.daysUntil <= 62);
  } else if (
    !personIds &&
    (question.includes('next') || question.includes('upcoming') || question.includes('soon'))
  ) {
    relevantDates = relevantDates.slice(0, 3);
  }

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            question: input.question,
            matchedDates: relevantDates,
            totalMatches: relevantDates.length,
            ...(window ? { window } : {}),
            note: 'Dates shown as month-day only. Full birth years are not shared for privacy.',
          },
          null,
          2,
        ),
      },
    ],
  };
}

export const answerFamilyDateQuestionToolDefinition = {
  name: 'answer_family_date_question',
  description:
    'Answers natural language questions about family dates like "When is mom\'s birthday?", "What anniversaries are coming up?", "Who has a birthday next month?"',
  inputSchema: {
    type: 'object' as const,
    properties: {
      question: {
        type: 'string',
        description: 'A natural language question about family dates',
      },
    },
    required: ['question'],
  },
};
