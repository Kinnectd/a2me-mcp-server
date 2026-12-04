import type { PersonMatch, FamilyMemberSearchResult, MessageContext } from '../types/index.js';
import { mockFamilyMembers, getMockFamilyDates } from '../mock/mock-family-data.js';

/**
 * The minimal member shape the resolver needs. Both the rich mock data and the live
 * `FamilyMemberDetail` satisfy it, so the same matching logic runs over mock or real family data —
 * the caller injects whichever (defaulting to mock keeps the unit tests provider-free).
 */
export interface ResolverMember {
  personId: string;
  displayName: string;
  relationshipLabel: string;
  /**
   * The gendered kinship word ("grandmother") when the person's gender is on record, else the
   * same neutral word as `relationshipLabel`. Used only to narrow a match; never shown as a fact.
   */
  genderedLabel?: string | null;
  interests?: string[];
  bioSummary?: string | null;
}

/**
 * Gendered kinship words and their neutral form. kinnectd-api labels family members with neutral
 * kinship ("parent", "grandparent", "sibling", "aunt/uncle") and only gives a gendered word when
 * the person's gender is on record, so a member asking about "grandma" has to be matched against
 * "grandparent". Mirrors kinnectd-core's GenderedKinshipLabeler.
 */
const GENDERED_TO_NEUTRAL: Record<string, string> = {
  mother: 'parent',
  father: 'parent',
  grandmother: 'grandparent',
  grandfather: 'grandparent',
  sister: 'sibling',
  brother: 'sibling',
  daughter: 'child',
  son: 'child',
  granddaughter: 'grandchild',
  grandson: 'grandchild',
  aunt: 'aunt/uncle',
  uncle: 'aunt/uncle',
  niece: 'niece/nephew',
  nephew: 'niece/nephew',
  wife: 'partner',
  husband: 'partner',
};

/** Everyday words people use for a relative → the neutral kinship(s) and the gendered word, if any. */
interface KinWord {
  neutral: string[];
  gendered?: string;
}
const PARTNER = ['partner', 'spouse'];
const KINSHIP_WORDS: Record<string, KinWord> = {
  parent: { neutral: ['parent'] },
  mom: { neutral: ['parent'], gendered: 'mother' },
  mum: { neutral: ['parent'], gendered: 'mother' },
  mama: { neutral: ['parent'], gendered: 'mother' },
  mommy: { neutral: ['parent'], gendered: 'mother' },
  mother: { neutral: ['parent'], gendered: 'mother' },
  dad: { neutral: ['parent'], gendered: 'father' },
  daddy: { neutral: ['parent'], gendered: 'father' },
  papa: { neutral: ['parent'], gendered: 'father' },
  father: { neutral: ['parent'], gendered: 'father' },
  grandparent: { neutral: ['grandparent'] },
  grandma: { neutral: ['grandparent'], gendered: 'grandmother' },
  grandmom: { neutral: ['grandparent'], gendered: 'grandmother' },
  granny: { neutral: ['grandparent'], gendered: 'grandmother' },
  gran: { neutral: ['grandparent'], gendered: 'grandmother' },
  nana: { neutral: ['grandparent'], gendered: 'grandmother' },
  grandmother: { neutral: ['grandparent'], gendered: 'grandmother' },
  grandpa: { neutral: ['grandparent'], gendered: 'grandfather' },
  granddad: { neutral: ['grandparent'], gendered: 'grandfather' },
  grandad: { neutral: ['grandparent'], gendered: 'grandfather' },
  gramps: { neutral: ['grandparent'], gendered: 'grandfather' },
  grandfather: { neutral: ['grandparent'], gendered: 'grandfather' },
  sibling: { neutral: ['sibling'] },
  sis: { neutral: ['sibling'], gendered: 'sister' },
  sister: { neutral: ['sibling'], gendered: 'sister' },
  bro: { neutral: ['sibling'], gendered: 'brother' },
  brother: { neutral: ['sibling'], gendered: 'brother' },
  child: { neutral: ['child'] },
  kid: { neutral: ['child'] },
  daughter: { neutral: ['child'], gendered: 'daughter' },
  son: { neutral: ['child'], gendered: 'son' },
  boy: { neutral: ['child'], gendered: 'son' },
  grandchild: { neutral: ['grandchild'] },
  grandkid: { neutral: ['grandchild'] },
  granddaughter: { neutral: ['grandchild'], gendered: 'granddaughter' },
  grandson: { neutral: ['grandchild'], gendered: 'grandson' },
  aunt: { neutral: ['aunt/uncle'], gendered: 'aunt' },
  auntie: { neutral: ['aunt/uncle'], gendered: 'aunt' },
  uncle: { neutral: ['aunt/uncle'], gendered: 'uncle' },
  niece: { neutral: ['niece/nephew'], gendered: 'niece' },
  nephew: { neutral: ['niece/nephew'], gendered: 'nephew' },
  cousin: { neutral: ['cousin'] },
  partner: { neutral: PARTNER },
  spouse: { neutral: PARTNER },
  'significant other': { neutral: PARTNER },
  wife: { neutral: PARTNER, gendered: 'wife' },
  husband: { neutral: PARTNER, gendered: 'husband' },
};

function normalizeQuery(query: string): string {
  return query
    .toLowerCase()
    .trim()
    .replace(/^my\s+/, '');
}

/** Splits "great-great-grandma" / "great grandma" into its "great-" prefix and the base word. */
function splitGreats(word: string): { greats: string; base: string } {
  const w = word
    .toLowerCase()
    .trim()
    .replace(/\bgreat\s+/g, 'great-');
  const m = /^((?:great-)*)(.*)$/.exec(w)!;
  return { greats: m[1], base: m[2] };
}

/** Own-property lookup, so a query like "constructor" is never mistaken for a kinship word. */
function kinWord(base: string): KinWord | undefined {
  return Object.hasOwn(KINSHIP_WORDS, base) ? KINSHIP_WORDS[base] : undefined;
}

/**
 * The neutral kinship for a single word ("mom" → "parent", "sister" → "sibling", "cousin" →
 * "cousin"), used to build compound labels such as "parent-in-law" or "step-parent".
 */
export function neutralKinship(word: string): string {
  const w = word.toLowerCase().trim();
  if (Object.hasOwn(GENDERED_TO_NEUTRAL, w)) return GENDERED_TO_NEUTRAL[w];
  return kinWord(w)?.neutral[0] ?? w;
}

/** The gendered kinship a word asks for ("mom" → "mother"), or undefined for neutral words. */
export function genderedKinship(word: string): string | undefined {
  const w = word.toLowerCase().trim();
  if (Object.hasOwn(GENDERED_TO_NEUTRAL, w)) return w;
  return kinWord(w)?.gendered;
}

/** True when the query is an everyday kinship word ("grandma", "my great grandpa"). */
export function isKinshipWord(query: string): boolean {
  return kinWord(splitGreats(normalizeQuery(query)).base) !== undefined;
}

/**
 * Scores an everyday kinship word ("grandma", "my dad", "great grandpa") against a member.
 * 0.9 = the member's kinship matches and, for a gendered word, their gender is on record and
 * agrees; 0.75 = kinship matches but gender is not on record (a candidate, never an assumption);
 * 0 = no match or gender on record that disagrees.
 */
export function kinshipScore(member: ResolverMember, query: string): number {
  const q = splitGreats(normalizeQuery(query));
  const kin = kinWord(q.base);
  if (!kin) return 0;

  const neutral = splitGreats(member.relationshipLabel);
  if (neutral.greats !== q.greats) return 0;
  const memberNeutral = GENDERED_TO_NEUTRAL[neutral.base] ?? neutral.base;
  if (!kin.neutral.includes(memberNeutral)) return 0;
  if (!kin.gendered) return 0.9;

  const gendered = splitGreats(member.genderedLabel || member.relationshipLabel).base;
  const genderOnRecord = gendered in GENDERED_TO_NEUTRAL;
  if (genderOnRecord) return gendered === kin.gendered ? 0.9 : 0;
  return 0.75;
}

function scoreMatch(member: ResolverMember, query: string): number {
  const normalized = normalizeQuery(query);
  // Live family labels are typically title-cased ("Parent", "Mother"); the mock's are lowercase.
  // Compare on a lowercased label so matching works either way — results still carry the
  // member's original label.
  const label = member.relationshipLabel.toLowerCase();

  // Exact name match
  if (member.displayName.toLowerCase() === normalized) return 1.0;

  // First name match
  const firstName = member.displayName.split(' ')[0].toLowerCase();
  if (firstName === normalized) return 0.95;

  // Relationship label exact match ("brother in law" matches "brother-in-law")
  if (label === normalized || label === normalized.replace(/\s+/g, '-')) return 0.9;

  // Everyday kinship word ("grandma" → a grandparent)
  // A recognized kinship word is decided here: a 0 means the kinship or a recorded gender
  // disagrees, so it must not fall through to partial matching below.
  if (isKinshipWord(query)) return kinshipScore(member, query);

  // Partial name match
  if (member.displayName.toLowerCase().includes(normalized)) return 0.7;

  // Partial relationship match
  if (label.includes(normalized)) return 0.6;

  return 0;
}

export function resolvePersonReference(
  userId: string,
  query: string,
  family: ResolverMember[] = mockFamilyMembers,
): FamilyMemberSearchResult {
  const members = family.filter((m) => m.personId !== userId);
  const scored: { member: ResolverMember; score: number }[] = members
    .map((member) => ({ member, score: scoreMatch(member, query) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      matches: [],
      ambiguous: false,
      suggestion: `No family member found matching "${query}".`,
    };
  }

  const topScore = scored[0].score;
  const topMatches = scored.filter((s) => s.score >= topScore - 0.1);

  const matches: PersonMatch[] = topMatches.map((s) => ({
    personId: s.member.personId,
    displayName: s.member.displayName,
    relationshipLabel: s.member.relationshipLabel,
    confidence: s.score,
  }));

  // Ambiguous when several people tie for the best score (e.g. two grandmothers on record), or
  // when nothing is a confident match and several are close.
  const tiedAtTop = scored.filter((s) => s.score === topScore).length > 1;
  const ambiguous = tiedAtTop || (matches.length > 1 && topScore < 0.9);

  return {
    matches,
    ambiguous,
    suggestion: ambiguous
      ? `Multiple matches found for "${query}". Did you mean: ${matches.map((m) => `${m.displayName} (${m.relationshipLabel})`).join(', ')}?`
      : null,
  };
}

export function resolveRelationshipReference(
  userId: string,
  label: string,
  family: ResolverMember[] = mockFamilyMembers,
): FamilyMemberSearchResult {
  const normalized = normalizeQuery(label);
  const members = family.filter((m) => m.personId !== userId);

  // Labels may be title-cased in live data — compare lowercased (see scoreMatch).
  const hyphenated = normalized.replace(/\s+/g, '-');
  const directMatch = members.filter((m) => {
    const l = m.relationshipLabel.toLowerCase();
    return l === normalized || l === hyphenated;
  });
  if (directMatch.length > 0) {
    return {
      matches: directMatch.map((m) => ({
        personId: m.personId,
        displayName: m.displayName,
        relationshipLabel: m.relationshipLabel,
        confidence: 0.95,
      })),
      ambiguous: directMatch.length > 1,
      suggestion:
        directMatch.length > 1
          ? `Found ${directMatch.length} family members with relationship "${label}".`
          : null,
    };
  }

  // Everyday kinship words ("dad", "grandma"); prefer people whose gender is on record and agrees.
  const scored = members
    .map((m) => ({ m, score: kinshipScore(m, label) }))
    .filter((s) => s.score > 0);
  if (scored.length > 0) {
    const top = Math.max(...scored.map((s) => s.score));
    const kinMatches = scored.filter((s) => s.score === top).map((s) => s.m);
    return {
      matches: kinMatches.map((m) => ({
        personId: m.personId,
        displayName: m.displayName,
        relationshipLabel: m.relationshipLabel,
        confidence: top,
      })),
      ambiguous: kinMatches.length > 1,
      suggestion:
        kinMatches.length > 1
          ? `Found ${kinMatches.length} family members who could be "${label}": ${kinMatches.map((m) => `${m.displayName} (${m.relationshipLabel})`).join(', ')}.`
          : null,
    };
  }

  return {
    matches: [],
    ambiguous: false,
    suggestion: `No family member found with relationship "${label}".`,
  };
}

export function resolvePersonByName(userId: string, name: string): FamilyMemberSearchResult {
  const normalized = name.toLowerCase().trim();
  const members = mockFamilyMembers.filter((m) => m.personId !== userId);

  const exactMatch = members.filter((m) => m.displayName.toLowerCase() === normalized);
  if (exactMatch.length > 0) {
    return {
      matches: exactMatch.map((m) => ({
        personId: m.personId,
        displayName: m.displayName,
        relationshipLabel: m.relationshipLabel,
        confidence: 1.0,
      })),
      ambiguous: false,
      suggestion: null,
    };
  }

  const firstNameMatch = members.filter(
    (m) => m.displayName.split(' ')[0].toLowerCase() === normalized,
  );
  if (firstNameMatch.length > 0) {
    return {
      matches: firstNameMatch.map((m) => ({
        personId: m.personId,
        displayName: m.displayName,
        relationshipLabel: m.relationshipLabel,
        confidence: 0.9,
      })),
      ambiguous: firstNameMatch.length > 1,
      suggestion:
        firstNameMatch.length > 1
          ? `Multiple people named "${name}" found: ${firstNameMatch.map((m) => `${m.displayName} (${m.relationshipLabel})`).join(', ')}`
          : null,
    };
  }

  const partialMatch = members.filter((m) => m.displayName.toLowerCase().includes(normalized));
  return {
    matches: partialMatch.map((m) => ({
      personId: m.personId,
      displayName: m.displayName,
      relationshipLabel: m.relationshipLabel,
      confidence: 0.7,
    })),
    ambiguous: partialMatch.length > 1,
    suggestion: partialMatch.length === 0 ? `No family member found named "${name}".` : null,
  };
}

export function resolveUpcomingDates(
  _userId: string,
  filters?: { type?: string; daysAhead?: number },
) {
  const dates = getMockFamilyDates();
  let result = dates;

  if (filters?.type) {
    result = result.filter((d) => d.type === filters.type);
  }
  if (filters?.daysAhead !== undefined) {
    const ahead = filters.daysAhead;
    result = result.filter((d) => d.daysUntil <= ahead);
  }
  return result;
}

export function getSafeMemoryContext(
  _userId: string,
  personId: string,
  family: ResolverMember[] = mockFamilyMembers,
): string[] {
  const member = family.find((m) => m.personId === personId);
  if (!member) return [];

  const memories: string[] = [];
  const interests = member.interests ?? [];
  if (interests.length > 0) {
    memories.push(`Known interests: ${interests.join(', ')}`);
  }
  if (member.bioSummary) {
    memories.push(member.bioSummary);
  }
  // Privacy-safe: no emails, phone numbers, addresses, or full DOBs
  return memories;
}

export function getMessageContext(
  userId: string,
  personReference: string,
  occasion?: string,
  tone?: string,
  family: ResolverMember[] = mockFamilyMembers,
): MessageContext | null {
  const result = resolvePersonReference(userId, personReference, family);
  if (result.matches.length === 0) return null;

  const person = result.matches[0];
  const member = family.find((m) => m.personId === person.personId);
  if (!member) return null;

  const memories = getSafeMemoryContext(userId, person.personId, family);
  const resolvedOccasion = occasion || 'general message';
  const interests = member.interests ?? [];

  const suggestedAngles: string[] = [];
  if (interests.length > 0) {
    suggestedAngles.push(
      `Reference their interest in ${interests[0]} or ${interests[1] || interests[0]}`,
    );
  }
  suggestedAngles.push(`Mention what they mean to you as your ${member.relationshipLabel}`);
  if (resolvedOccasion === 'birthday') {
    suggestedAngles.push('Include a warm birthday wish');
    suggestedAngles.push('Recall a shared memory or experience');
  }
  if (tone) {
    suggestedAngles.push(`Keep the tone ${tone}`);
  }

  return {
    resolvedPerson: person,
    relationshipToUser: member.relationshipLabel,
    occasion: resolvedOccasion,
    relevantContext: memories,
    suggestedMessageAngles: suggestedAngles,
    privacyNotes: [
      'No personal contact information included.',
      'Only month/day of birthday shared (not full DOB or year).',
      'No physical addresses or private account details exposed.',
    ],
  };
}
