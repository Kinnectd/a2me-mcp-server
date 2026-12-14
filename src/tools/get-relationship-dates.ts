import { z } from 'zod';
import { requireAuth } from '../auth/auth-context.js';
import { A2MeApiClient } from '../client/a2me-api-client.js';
import { config } from '../config.js';
import { resolvePersonInput } from './resolve-person.js';
import type { FamilyMemberDetail, PartnershipDate, PartnershipRecord } from '../types/index.js';

/**
 * Read-only answers about relationship dates (kinnectd-strategy#372): "when did my parents get married?",
 * "how long have X and Y been together?". Only dates on record are reported, at the precision the member gave
 * them, and only for relationships kinnectd-api returned for this viewer (it applies the privacy rules). A date
 * that is not on record is said to be missing, never estimated. Wording is neutral and a partner who has died is
 * never described as if living.
 */

export const getRelationshipDatesSchema = z.object({
  personName: z.string().min(1),
  otherPersonName: z.string().min(1).optional(),
});

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** A date as the member knew it: a year alone shows only the year, month and year no day. */
export function formatPartnershipDate(d: PartnershipDate): string {
  const [y, m, day] = d.date.split('-').map(Number);
  if (d.precision === 'YEAR') return String(y);
  if (d.precision === 'MONTH') return `${MONTHS[m - 1]} ${y}`;
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

const TYPE_WORD: Record<string, string> = {
  MARRIED: 'married',
  ENGAGED: 'engaged',
  DATING: 'together',
  DIVORCED: 'formerly married or together (ended)',
};

export interface PartnershipAnswer {
  people: [string, string];
  status: 'current' | 'ended';
  relationshipType: string;
  togetherSince: string | null;
  engaged: string | null;
  married: string | null;
  endedOn: string | null;
  /** True when either person has died: wording is past tense and an anniversary "would have been". */
  aPartnerHasDied: boolean;
  /** Month and day of the wedding anniversary, only when the full day is on record and the couple is current. */
  anniversaryMonthDay: string | null;
  summary: string;
  missing: string[];
}

function ordinalYears(n: number): string {
  return `${n} year${n === 1 ? '' : 's'}`;
}

/** Pure: describes one partnership using only what is on record. */
export function describePartnership(
  personName: string,
  personDeceased: boolean,
  p: PartnershipRecord,
): PartnershipAnswer {
  const died = personDeceased || p.partnerDeceased || p.facts?.pastTense === true;
  const status = p.ended ? 'ended' : 'current';
  const togetherSince = p.dating ? formatPartnershipDate(p.dating) : null;
  const engaged = p.engaged ? formatPartnershipDate(p.engaged) : null;
  const married = p.married ? formatPartnershipDate(p.married) : null;
  const endedOn = p.endedOn ? formatPartnershipDate(p.endedOn) : null;
  const missing: string[] = [];
  if (!togetherSince) missing.push('together since');
  if (!engaged && p.partnerType !== 'DATING') missing.push('engagement date');
  if (!married && (p.partnerType === 'MARRIED' || p.partnerType === 'DIVORCED')) {
    missing.push('wedding date');
  }

  const parts: string[] = [];
  const names = `${personName} and ${p.partnerName}`;
  if (status === 'ended') {
    parts.push(`${names}'s relationship is recorded as ended${endedOn ? ` in ${endedOn}` : ''}.`);
  } else if (p.partnerType === 'MARRIED') {
    parts.push(
      `${names} ${died ? 'were' : 'are'} married${married ? `: ${died ? 'married' : 'since'} ${married}` : ', but no wedding date is on record'}.`,
    );
  } else if (p.partnerType === 'ENGAGED') {
    parts.push(`${names} ${died ? 'were' : 'are'} engaged.`);
  } else {
    parts.push(`${names} ${died ? 'were' : 'are'} together.`);
  }
  if (togetherSince) parts.push(`Together since ${togetherSince}.`);
  if (engaged && status === 'current' && p.partnerType !== 'MARRIED')
    parts.push(`Engaged ${engaged}.`);
  if (engaged && (status === 'ended' || p.partnerType === 'MARRIED'))
    parts.push(`Engaged ${engaged}.`);
  if (status === 'ended' && married) parts.push(`Married ${married}.`);

  const f = p.facts;
  if (status === 'current' && f) {
    if (f.togetherYears != null) {
      parts.push(
        died
          ? `That was ${ordinalYears(f.togetherYears)} together.`
          : `That is ${ordinalYears(f.togetherYears)} together.`,
      );
    }
    if (f.marriedYears != null) {
      parts.push(
        died
          ? `Married for ${ordinalYears(f.marriedYears)}.`
          : `Married ${ordinalYears(f.marriedYears)}.`,
      );
    }
  } else if (
    status === 'ended' &&
    f?.marriedDurationYears != null &&
    f.marriedFromYear &&
    f.marriedToYear
  ) {
    parts.push(
      `Married ${f.marriedFromYear} to ${f.marriedToYear} (${ordinalYears(f.marriedDurationYears)}).`,
    );
  }

  let anniversaryMonthDay: string | null = null;
  if (status === 'current' && p.married && p.married.precision === 'DAY') {
    const [, m, d] = p.married.date.split('-').map(Number);
    anniversaryMonthDay = `${MONTHS[m - 1]} ${d}`;
    parts.push(
      died
        ? `Their wedding anniversary would have been ${anniversaryMonthDay}.`
        : `Their wedding anniversary is ${anniversaryMonthDay}.`,
    );
  }
  if (!p.dating && !p.engaged && !p.married && !endedOn) {
    parts.push('No relationship dates are on record.');
  }

  return {
    people: [personName, p.partnerName],
    status,
    relationshipType: TYPE_WORD[p.partnerType] ?? 'together',
    togetherSince,
    engaged,
    married,
    endedOn,
    aPartnerHasDied: died,
    anniversaryMonthDay,
    summary: parts.join(' '),
    missing,
  };
}

function text(body: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(body, null, 2) }] };
}

export async function getRelationshipDates(input: z.infer<typeof getRelationshipDatesSchema>) {
  const auth = requireAuth();
  const client = new A2MeApiClient(config.a2meApiUrl, config.a2meAuthToken);

  const person = await resolvePersonInput(client, auth.userId, input.personName);
  if (!person.ok) return text({ error: person.message });
  let otherId: string | undefined;
  if (input.otherPersonName) {
    const o = await resolvePersonInput(client, auth.userId, input.otherPersonName);
    if (!o.ok) return text({ error: o.message });
    otherId = o.personId;
  }
  return relationshipDatesForPeople(client, auth.userId, person.personId, otherId);
}

/** By ids already resolved against the caller's roster (also used by answer_family_date_question). */
export async function relationshipDatesForPeople(
  client: A2MeApiClient,
  authUserId: string,
  personId: string,
  otherId?: string,
) {
  // requireAuth() returns a placeholder id in live mode; the real viewer is whoever the bearer token is.
  let viewerId = authUserId;
  try {
    viewerId = (await client.getMe()).id || authUserId;
  } catch {
    // keep the context id
  }
  const family = await client.getFamilyMembersDetailed(authUserId);
  const byId = new Map<string, FamilyMemberDetail>(family.map((m) => [m.personId, m]));
  const person = byId.get(personId) ?? (await resolveSelf(client, personId));
  if (!person) return text({ error: 'No such family member.' });
  // A quiet placeholder is a living relative nobody has claimed: no dates or facts about them.
  if (person.isQuietPlaceholder) {
    return text({ message: `No relationship dates are on record for ${person.displayName}.` });
  }
  const other = otherId ? byId.get(otherId) : undefined;

  const personDeceased = person.isLegacyAccount === true;
  const all = await client.getPartnerships(personId);
  // Only partners in the viewer's family roster (or the viewer), never a quiet placeholder, and the named
  // partner if one was asked about.
  const shown = all
    .filter(
      (p) =>
        p.partnerId === viewerId ||
        (byId.has(p.partnerId) && !byId.get(p.partnerId)?.isQuietPlaceholder),
    )
    .filter((p) => !otherId || p.partnerId === otherId);

  if (shown.length === 0) {
    return text({
      message: other
        ? `No relationship between ${person.displayName} and ${other.displayName} is on record that you can see.`
        : `No partner or relationship dates are on record for ${person.displayName} that you can see.`,
      note: 'Only dates members have recorded are shown; none are estimated.',
    });
  }
  return text({
    relationships: shown.map((p) => describePartnership(person.displayName, personDeceased, p)),
    note: 'Only dates on record, shown as precisely as they were entered. Nothing is estimated.',
  });
}

async function resolveSelf(client: A2MeApiClient, personId: string) {
  const me = await client.getMe();
  return me.id === personId
    ? ({ personId, displayName: me.displayName, isLegacyAccount: false } as FamilyMemberDetail)
    : null;
}

export const getRelationshipDatesToolDefinition = {
  name: 'get_relationship_dates',
  description:
    'Relationship dates for a family member or a couple: together since, engaged, married, when it ended, and how long, using only dates on record.',
  inputSchema: {
    type: 'object' as const,
    properties: {
      personName: { type: 'string', description: 'A family member ("mom", "Sarah")' },
      otherPersonName: {
        type: 'string',
        description: 'Optional: their partner, to ask about one couple',
      },
    },
    required: ['personName'],
  },
};
