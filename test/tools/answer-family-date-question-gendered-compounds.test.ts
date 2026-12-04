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

// Gender on record for the step-parents and parents-in-law; two cousins; two brothers-in-law.
const members = [
  member('sm', 'Rita Stone', 'step-parent', 'step-mother'),
  member('sf', 'Rick Stone', 'step-parent', 'step-father'),
  member('mil', 'Ana Park', 'parent-in-law', 'mother-in-law'),
  member('fil', 'Joon Park', 'parent-in-law', 'father-in-law'),
  member('c1', 'José Ortiz', 'cousin'),
  member('c2', 'Lucia Ortiz', 'cousin'),
  member('bil1', 'Sam Park', 'brother-in-law'),
  member('bil2', 'Tom Reed', 'brother-in-law'),
  member('b1', 'Leo Miller', 'sibling', 'brother'),
  member('m1', 'Sarah Miller', 'parent', 'mother'),
];

const dates = members.map((m, i) => ({
  date: '01-01',
  type: 'birthday',
  title: `${m.displayName}'s Birthday`,
  relatedPersonIds: [m.personId],
  relationshipLabels: [],
  daysUntil: 10 + i,
}));

vi.mock('../../src/client/a2me-api-client.js', () => ({
  A2MeApiClient: class {
    getUpcomingDates = async () => dates;
    getFamilyMembersDetailed = async () => members;
  },
}));

const { answerFamilyDateQuestion } = await import('../../src/tools/answer-family-date-question.js');
const who = async (question: string) => {
  const r = JSON.parse((await answerFamilyDateQuestion({ question })).content[0].text);
  return (r.matchedDates as { relatedPersonIds: string[] }[])
    .map((d) => d.relatedPersonIds[0])
    .sort();
};

describe('answer_family_date_question: plural and gendered compounds', () => {
  it('"brothers in law" covers every brother-in-law and nobody else', async () => {
    expect(await who("When are my brothers in law's birthdays?")).toEqual(['bil1', 'bil2']);
  });

  it('"step mom" keeps the recorded step-mother and excludes the step-father', async () => {
    expect(await who("When is my step mom's birthday?")).toEqual(['sm']);
  });

  it('"mom in law" excludes a recorded father-in-law', async () => {
    expect(await who("When is my mom in law's birthday?")).toEqual(['mil']);
  });
});

describe('answer_family_date_question: name-qualified relationships', () => {
  it('"my cousin José" is one person, not every cousin', async () => {
    expect(await who("When is my cousin José's birthday?")).toEqual(['c1']);
  });

  it('separate references are still combined', async () => {
    expect(await who("When are José's and mom's birthdays?")).toEqual(['c1', 'm1']);
  });

  it('"my cousins" still means every cousin', async () => {
    expect(await who("When are my cousins' birthdays?")).toEqual(['c1', 'c2']);
  });
});
