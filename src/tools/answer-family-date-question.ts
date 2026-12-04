import { z } from 'zod';
import { requireAuth } from '../auth/auth-context.js';
import { A2MeApiClient } from '../client/a2me-api-client.js';
import { config } from '../config.js';
import type { FamilyMemberDetail } from '../types/index.js';
import {
  genderedKinship,
  kinshipScore,
  neutralKinship,
} from '../resolver/family-context-resolver.js';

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
type Reference = { kind: 'name' | 'relation'; ids: string[] };

/** Singular spellings of a plural reference: "cousins" → "cousin", "brothers-in-law" →
 * "brother-in-law", "step-moms" → "step-mom". */
function referenceForms(token: string): string[] {
  const forms = [token];
  const inLaw = /^(.+?)s-in-law$/u.exec(token);
  if (inLaw) forms.push(`${inLaw[1]}-in-law`);
  else if (token.length > 3 && token.endsWith('s')) forms.push(token.slice(0, -1));
  return forms;
}

/**
 * A step/in-law compound ("step-mom", "mother-in-law") against the api's labels. The neutral
 * label ("step-parent", "parent-in-law") is a candidate; a recorded gendered label that agrees
 * ("step-mother") is preferred, and one that disagrees ("step-father") is excluded.
 */
function resolveCompound(form: string, members: FamilyMemberDetail[]): string[] | null {
  const m = /^step-(.+)$/u.exec(form) ?? /^(.+)-in-law$/u.exec(form);
  if (!m) return null;
  const step = form.startsWith('step-');
  const neutral = neutralKinship(m[1]);
  const gendered = genderedKinship(m[1]);
  const shape = (w: string) => (step ? [`step-${w}`, `step${w}`] : [`${w}-in-law`]);
  const neutralLabels = shape(neutral);
  const wanted = gendered ? shape(gendered) : [];

  const scored = members
    .map((mem) => {
      const label = norm(mem.relationshipLabel);
      const g = norm(mem.genderedLabel) || label;
      if (wanted.includes(g) || wanted.includes(label)) return { mem, score: 0.9 };
      if (!neutralLabels.includes(label)) return { mem, score: 0 };
      if (!gendered || g === label) return { mem, score: gendered ? 0.75 : 0.9 };
      return { mem, score: 0 }; // gender on record and it disagrees
    })
    .filter((x) => x.score > 0);
  if (scored.length === 0) return [];
  const top = Math.max(...scored.map((x) => x.score));
  return scored.filter((x) => x.score === top).map((x) => x.mem.personId);
}

/**
 * The family members one reference names: a first name, a literal or gendered relationship label
 * ("cousin", "brother-in-law"), a step/in-law compound, or an everyday kinship word ("mom",
 * "grandparents"). Plurals ask about everyone who fits; when gender is on record, the people it
 * agrees with are preferred.
 */
function resolveReference(token: string, members: FamilyMemberDetail[]): Reference {
  const byName = members.filter((m) => {
    const first = m.displayName.split(' ')[0]?.toLowerCase();
    return !!first && first.length > 1 && first === token;
  });
  if (byName.length > 0) return { kind: 'name', ids: byName.map((m) => m.personId) };

  const forms = referenceForms(token);
  const byLabel = members.filter(
    (m) => forms.includes(norm(m.genderedLabel)) || forms.includes(norm(m.relationshipLabel)),
  );
  if (byLabel.length > 0) return { kind: 'relation', ids: byLabel.map((m) => m.personId) };

  for (const f of forms) {
    const compound = resolveCompound(f, members);
    if (compound !== null) {
      // Never fall back to the bare word: "step-mom" is not "mom".
      if (compound.length > 0) return { kind: 'relation', ids: compound };
      continue;
    }
    const kin = members.filter((m) => kinshipScore(m, f) > 0);
    if (kin.length === 0) continue;
    const top = Math.max(...kin.map((m) => kinshipScore(m, f)));
    return {
      kind: 'relation',
      ids: kin.filter((m) => kinshipScore(m, f) === top).map((m) => m.personId),
    };
  }
  return { kind: 'relation', ids: [] };
}

/**
 * Resolves every reference in the question and combines them ("my cousin's and mom's
 * birthdays"). A relationship directly qualified by a name ("my cousin José", "grandma Ruth")
 * is one reference: the people both words fit.
 */
export function resolveQuestionPeople(
  tokens: string[],
  members: FamilyMemberDetail[],
): Set<string> {
  const refs = tokens.map((t) => resolveReference(t, members));
  const found = new Set<string>();
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    const next = refs[i + 1];
    if (ref.kind === 'relation' && ref.ids.length > 0 && next?.kind === 'name') {
      const both = next.ids.filter((id) => ref.ids.includes(id));
      if (both.length > 0) {
        both.forEach((id) => found.add(id));
        i++; // the name is consumed by this phrase
        continue;
      }
    }
    ref.ids.forEach((id) => found.add(id));
  }
  return found;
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
  const found = resolveQuestionPeople(tokens, members);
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
