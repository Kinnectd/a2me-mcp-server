import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/auth/auth-context.js', () => ({
  requireAuth: () => ({ userId: 'self', displayName: 'Jordan', isAuthenticated: true }),
}));

const member = (personId: string, displayName: string, label: string, gendered = label) => ({
  personId,
  displayName,
  relationshipLabel: label,
  genderedLabel: gendered,
  interests: [],
  bioSummary: null,
});

const members = [
  member('b1', 'Leo Miller', 'sibling', 'brother'),
  member('bil', 'Sam Park', 'brother-in-law'),
  member('m1', 'Sarah Miller', 'parent', 'mother'),
  member('d1', 'Michael Miller', 'parent', 'father'),
  member('c1', 'José Ortiz', 'cousin'),
  member('mil', 'Ana Park', 'parent-in-law'),
  member('sp', 'Rick Stone', 'step-parent'),
  member('gg', 'Ruth Miller', 'great-grandparent', 'great-grandmother'),
  member('g1', 'Margaret Miller', 'grandparent', 'grandmother'),
];

const birthday = (m: { personId: string; displayName: string }, daysUntil: number) => ({
  date: '01-01',
  type: 'birthday',
  title: `${m.displayName}'s Birthday`,
  relatedPersonIds: [m.personId],
  relationshipLabels: [],
  daysUntil,
});
const dates = members.map((m, i) => birthday(m, 10 + i));

vi.mock('../../src/client/a2me-api-client.js', () => ({
  A2MeApiClient: class {
    getUpcomingDates = async () => dates;
    getFamilyMembersDetailed = async () => members;
  },
}));

const { answerFamilyDateQuestion, normalizeCompoundRelationships } =
  await import('../../src/tools/answer-family-date-question.js');
const who = async (question: string) => {
  const r = JSON.parse((await answerFamilyDateQuestion({ question })).content[0].text);
  return (r.matchedDates as { relatedPersonIds: string[] }[])
    .map((d) => d.relatedPersonIds[0])
    .sort();
};

describe('normalizeCompoundRelationships', () => {
  it.each([
    ['my brother in law', 'my brother-in-law'],
    ['mother in law', 'mother-in-law'],
    ['brothers in law', 'brothers-in-law'],
    ['step mom', 'step-mom'],
    ['great grand mother', 'great-grandmother'],
    ['great great grandpa', 'great-great-grandpa'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeCompoundRelationships(input)).toBe(expected);
  });
});

describe('answer_family_date_question: compound relationships', () => {
  it('"brother in law" picks the brother-in-law, not the brother', async () => {
    expect(await who("When is my brother in law's birthday?")).toEqual(['bil']);
  });

  it('"mother in law" resolves to a parent-in-law', async () => {
    expect(await who("When is my mother in law's birthday?")).toEqual(['mil']);
  });

  it('"step mom" resolves to the step-parent and never to mom', async () => {
    expect(await who("When is my step mom's birthday?")).toEqual(['sp']);
  });

  it('"great grand mother" keeps its generation', async () => {
    expect(await who("When is my great grand mother's birthday?")).toEqual(['gg']);
  });
});

describe('answer_family_date_question: mixed references', () => {
  it('a label and a kinship word are both answered', async () => {
    expect(await who("When are my cousin's and mom's birthdays?")).toEqual(['c1', 'm1']);
  });

  it('a name and a kinship word are both answered', async () => {
    expect(await who("When are José's and mom's birthdays?")).toEqual(['c1', 'm1']);
  });

  it('a compound and a kinship word are both answered', async () => {
    expect(await who("When are my brother in law's and grandma's birthdays?")).toEqual([
      'bil',
      'g1',
    ]);
  });
});
