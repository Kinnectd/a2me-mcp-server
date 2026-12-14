import { currentTimeZone, ymdInZone } from '../timezone.js';
import { z } from 'zod';
import { requireAuth } from '../auth/auth-context.js';
import { A2MeApiClient } from '../client/a2me-api-client.js';
import { config } from '../config.js';
import { relationshipDatesForPeople } from './get-relationship-dates.js';
import type { FamilyMemberDetail } from '../types/index.js';
import {
  genderedKinship,
  isKinshipWord,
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
/** One resolved reference. `unmatched` marks a relationship we recognized ("step-mom") that
 * fits nobody in the family, so it narrows to no one rather than to everyone. */
type Reference = { kind: 'name' | 'relation'; ids: string[]; unmatched?: boolean };

/** A word of the question, and whether a list or possessive boundary follows it ("José's,"). */
export type QuestionToken = { word: string; boundaryAfter: boolean };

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

  let recognized = false;
  for (const f of forms) {
    const compound = resolveCompound(f, members);
    if (compound !== null || isKinshipWord(f)) recognized = true;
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
  return { kind: 'relation', ids: [], unmatched: recognized };
}

/**
 * Resolves every reference in the question and combines them ("my cousin's and mom's
 * birthdays"). A relationship directly qualified by a name ("my cousin José", "grandma Ruth")
 * is one reference: the people both words fit.
 */
export function resolveQuestionPeople(
  tokens: QuestionToken[],
  members: FamilyMemberDetail[],
): { ids: Set<string>; unmatched: string[] } {
  const refs = tokens.map((t) => resolveReference(t.word, members));
  const ids = new Set<string>();
  const unmatched: string[] = [];
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    const next = refs[i + 1];
    // An adjacent relationship + name with no list or possessive boundary between them ("my
    // cousin José's", "grandma Ruth") is one phrase; "my cousins', José's" are separate
    // references. The relationship is resolved within the named people (not ranked across the
    // whole family), and the phrase is consumed either way: the name is the more
    // specific part, so it wins if the relationship doesn't fit.
    const isRelationWord = ref.kind === 'relation' && (ref.ids.length > 0 || ref.unmatched);
    if (isRelationWord && !tokens[i].boundaryAfter && next?.kind === 'name') {
      const named = members.filter((m) => next.ids.includes(m.personId));
      // Ranked within the named group only, so a recorded gender still wins among people who
      // share a first name ("grandma Ruth" with two Ruths).
      const fits = resolveReference(tokens[i].word, named).ids;
      (fits.length > 0 ? fits : named.map((m) => m.personId)).forEach((id) => ids.add(id));
      i++; // the name is consumed by this phrase
      continue;
    }
    if (ref.unmatched) unmatched.push(tokens[i].word);
    ref.ids.forEach((id) => ids.add(id));
  }
  return { ids, unmatched };
}

/** Words that only introduce the name after a relationship ("my cousin named José"). */
const NAME_QUALIFIERS = new Set(['named', 'called']);

/** Splits a question into words (Unicode-aware; multi-word relationships kept whole), noting
 * where a possessive or list separator (, ; &) ends a reference. Qualifiers like "named" are
 * dropped so the relationship and the name stay adjacent. */
export function tokenizeQuestion(question: string): QuestionToken[] {
  const text = normalizeCompoundRelationships(question.toLowerCase());
  const out: QuestionToken[] = [];
  for (const m of text.matchAll(/[\p{L}\p{M}]+(?:[-'’/][\p{L}\p{M}]+)*/gu)) {
    const raw = m[0];
    const rest = text.slice((m.index ?? 0) + raw.length);
    const possessive = /['’]s$/u.test(raw) || /^['’]/u.test(rest);
    const word = raw.replace(/['’]s?$/u, '');
    if (NAME_QUALIFIERS.has(word)) continue;
    out.push({ word, boundaryAfter: possessive || /^\s*[,;&]/u.test(rest) });
  }
  return out;
}

export const answerFamilyDateQuestionSchema = z.object({
  question: z.string().min(1),
});

export async function answerFamilyDateQuestion(
  input: z.infer<typeof answerFamilyDateQuestionSchema>,
) {
  const auth = requireAuth();
  const client = new A2MeApiClient(config.a2meApiUrl, config.a2meAuthToken);
  const question = input.question.toLowerCase();

  // Every reference in the question is resolved on its own and the results are combined, so
  // "my cousin's and mom's birthdays" covers both. Whole words only: "Al" never matches "all".
  // A recognized relationship that fits nobody ("step mom" with no step-parent) narrows to no
  // one, never to the whole family.
  const members = await client.getFamilyMembersDetailed(auth.userId);
  const { ids: found, unmatched } = resolveQuestionPeople(tokenizeQuestion(question), members);
  const personIds: Set<string> | null = found.size > 0 || unmatched.length > 0 ? found : null;

  // Couple questions (married, wedding, engaged, how long together) are answered from the relationship dates
  // on record (kinnectd-strategy#372), not from the upcoming-dates list. "Together" alone is not enough
  // ("birthdays so we can celebrate together"), and birthday questions are never couple questions.
  // Upcoming-list requests ("what wedding anniversaries are coming up", events, time windows) stay on the
  // upcoming-dates path.
  const asksCoupleDates =
    !/\b(birthdays?|events?|anniversar\w*|coming up|upcoming|this (week|month)|next (week|month))\b/.test(
      question,
    ) &&
    (/\b(married|marry|marriage|wedding|engaged|engagement|dating)\b/.test(question) ||
      (/\btogether\b/.test(question) &&
        /\b(how long|since when|when did|been together)\b/.test(question)));
  if (asksCoupleDates) {
    const say = (message: string) => ({
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({ question: input.question, message }, null, 2),
        },
      ],
    });
    let ids = [...found];
    // "my parents": a parent's partnerships include the other parent.
    if (ids.length === 0 && /\bparents\b/.test(question)) {
      const parent = members.find((m) =>
        ['mother', 'father', 'parent'].includes(m.relationshipLabel.toLowerCase()),
      );
      if (parent) ids = [parent.personId];
    }
    // A reference that fits nobody must not widen to someone else's relationships.
    if (unmatched.length > 0) {
      return say(
        `No family member matches ${unmatched.map((w) => w.replace(/-/g, ' ')).join(', ')}, so I can't look up their relationship dates.`,
      );
    }
    if (ids.length === 0) {
      return say(
        'Tell me whose relationship you mean (for example "when did mom and dad get married?").',
      );
    }
    // "mom and Alice" where Alice is not in the roster: an explicit second party that did not resolve must
    // not fall back to mom's other relationships.
    const afterAnd = /\band\s+(?:my\s+)?([\p{L}\p{M}'’-]+)/u.exec(question)?.[1];
    const NOT_A_NAME = new Set([
      'get',
      'got',
      'when',
      'how',
      'were',
      'are',
      'was',
      'did',
      'do',
      'the',
      'i',
      'we',
      'they',
      'he',
      'she',
      'what',
      'who',
      'is',
      'have',
      'has',
      'been',
      'if',
      'then',
      'where',
      'why',
      'which',
      'married',
      'marry',
      'marriage',
      'engaged',
      'engagement',
      'wedding',
      'dating',
      'together',
    ]);
    if (ids.length < 2 && afterAnd && !NOT_A_NAME.has(afterAnd) && ids.length > 0) {
      return say(
        `I could not match "${afterAnd}" to someone in your family, so I can't look up that couple. Check the name or ask about one person.`,
      );
    }
    if (ids.length > 2) {
      return say(
        'That matches more than two people. Name one couple (for example "mom and dad") and I will look it up.',
      );
    }
    return relationshipDatesForPeople(client, auth.userId, ids[0], ids[1]);
  }

  const allDates = await client.getUpcomingDates(auth.userId, 365);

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
  const thisMonth = ymdInZone(now, currentTimeZone()).month;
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
            ...(unmatched.length > 0
              ? { noFamilyMemberFor: unmatched.map((w) => w.replace(/-/g, ' ')) }
              : {}),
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
