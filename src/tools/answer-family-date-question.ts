import { z } from 'zod';
import { requireAuth } from '../auth/auth-context.js';
import { A2MeApiClient } from '../client/a2me-api-client.js';
import { config } from '../config.js';
import type { FamilyMemberDetail } from '../types/index.js';
import { kinshipScore, neutralKinship } from '../resolver/family-context-resolver.js';

/**
 * Joins multi-word relationships into one hyphenated token before splitting, so "brother in
 * law" is never read as "brother", and "great grand mother" keeps its generation:
 * "brother in law" → "brother-in-law", "step mom" → "step-mom", "great grand mother" →
 * "great-grandmother".
 */
export function normalizeCompoundRelationships(text: string): string {
  return text
    .replace(
      /\bgrand[\s-]+(mother|father|ma|pa|mom|dad|parent|son|daughter|child|kid)/gu,
      'grand$1',
    )
    .replace(/([\p{L}\p{M}]+)[\s-]+in[\s-]+laws?\b/gu, '$1-in-law')
    .replace(/\b(step|half)[\s-]+/gu, '$1-')
    .replace(/\bgreat[\s-]+/gu, 'great-');
}

const norm = (label: string | null | undefined) =>
  (label ?? '').toLowerCase().trim().replace(/\s+/g, '-');

/**
 * The family members one reference names: a first name, a literal or gendered relationship label
 * ("cousin", "brother-in-law"), a step/in-law compound ("mother-in-law" → a "parent-in-law"), or
 * an everyday kinship word ("mom", "grandparents"). Plurals ask about everyone who fits; when
 * gender is on record, the people it agrees with are preferred.
 */
function resolveReference(token: string, members: FamilyMemberDetail[]): string[] {
  const forms = token.endsWith('s') && token.length > 3 ? [token, token.slice(0, -1)] : [token];

  const byName = members.filter((m) => {
    const first = m.displayName.split(' ')[0]?.toLowerCase();
    return !!first && first.length > 1 && first === token;
  });
  const byLabel = members.filter(
    (m) => forms.includes(norm(m.genderedLabel)) || forms.includes(norm(m.relationshipLabel)),
  );
  if (byName.length > 0 || byLabel.length > 0) {
    return [...byName, ...byLabel].map((m) => m.personId);
  }

  for (const f of forms) {
    const compound = /^step-(.+)$/u.exec(f) ?? /^(.+)-in-law$/u.exec(f);
    if (compound) {
      // "brothers-in-law" asks about every brother-in-law: singularize the base word.
      const base = compound[1];
      const n = neutralKinship(base.length > 3 && base.endsWith('s') ? base.slice(0, -1) : base);
      const labels = f.startsWith('step-') ? [`step-${n}`, `step${n}`] : [`${n}-in-law`];
      const hits = members.filter((m) => labels.includes(norm(m.relationshipLabel)));
      if (hits.length > 0) return hits.map((m) => m.personId);
      continue; // never fall back to the bare word: "step-mom" is not "mom"
    }
    const kin = members.filter((m) => kinshipScore(m, f) > 0);
    if (kin.length === 0) continue;
    const top = Math.max(...kin.map((m) => kinshipScore(m, f)));
    return kin.filter((m) => kinshipScore(m, f) === top).map((m) => m.personId);
  }
  return [];
}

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
  // Unicode-aware tokens ("José's" stays one name); multi-word relationships become one token.
  const tokens = (
    normalizeCompoundRelationships(question).match(/[\p{L}\p{M}]+(?:[-'’/][\p{L}\p{M}]+)*/gu) ?? []
  ).map((w) => w.replace(/['’]s?$/u, ''));

  // Every reference in the question is resolved on its own and the results are combined, so
  // "my cousin's and mom's birthdays" covers both. Whole words only: "Al" never matches "all".
  const members = await client.getFamilyMembersDetailed(auth.userId);
  const found = new Set<string>();
  for (const token of new Set(tokens)) {
    for (const id of resolveReference(token, members)) found.add(id);
  }
  const personIds: Set<string> | null = found.size > 0 ? found : null;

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
