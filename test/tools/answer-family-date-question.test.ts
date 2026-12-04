import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/auth/auth-context.js', () => ({
  requireAuth: () => ({ userId: 'self', displayName: 'Jordan', isAuthenticated: true }),
}));

const md = (offsetDays: number) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};

const members = [
  {
    personId: 'g1',
    displayName: 'Margaret Miller',
    relationshipLabel: 'grandparent',
    genderedLabel: 'grandparent',
  },
  {
    personId: 'p1',
    displayName: 'Sarah Miller',
    relationshipLabel: 'parent',
    genderedLabel: 'parent',
  },
  {
    personId: 'a1',
    displayName: 'Al Miller',
    relationshipLabel: 'aunt/uncle',
    genderedLabel: 'aunt/uncle',
  },
];
const dates = [
  {
    date: md(3),
    type: 'birthday',
    title: "Margaret Miller's Birthday",
    relatedPersonIds: ['g1'],
    relationshipLabels: ['grandparent'],
    daysUntil: 3,
  },
  {
    date: md(200),
    type: 'birthday',
    title: "Sarah Miller's Birthday",
    relatedPersonIds: ['p1'],
    relationshipLabels: ['parent'],
    daysUntil: 200,
  },
  {
    date: md(250),
    type: 'birthday',
    title: "Al Miller's Birthday",
    relatedPersonIds: ['a1'],
    relationshipLabels: ['aunt/uncle'],
    daysUntil: 250,
  },
];

vi.mock('../../src/client/a2me-api-client.js', () => ({
  A2MeApiClient: class {
    getUpcomingDates = async () => dates;
    getFamilyMembersDetailed = async () => members;
  },
}));

const { answerFamilyDateQuestion } = await import('../../src/tools/answer-family-date-question.js');
const ask = async (question: string) =>
  JSON.parse((await answerFamilyDateQuestion({ question })).content[0].text);

describe('answer_family_date_question', () => {
  beforeEach(() => vi.clearAllMocks());

  it('answers "when is grandma\'s birthday" over a neutral grandparent label', async () => {
    const r = await ask("When is grandma's birthday?");
    expect(r.matchedDates.map((d: { title: string }) => d.title)).toEqual([
      "Margaret Miller's Birthday",
    ]);
  });

  it('answers "mom" with the parent', async () => {
    const r = await ask("When is mom's birthday?");
    expect(r.matchedDates.map((d: { title: string }) => d.title)).toEqual([
      "Sarah Miller's Birthday",
    ]);
  });

  it('"this week" only returns dates in the next 7 days', async () => {
    const r = await ask('Any birthdays this week?');
    expect(r.window).toBe('this week');
    expect(r.matchedDates).toHaveLength(1);
  });

  it('matches first names as whole words ("all" is not "Al")', async () => {
    const r = await ask('Show me all the birthdays');
    expect(r.totalMatches).toBe(3);
  });
});
