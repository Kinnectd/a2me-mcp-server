import { describe, it, expect } from 'vitest';
import {
  resolveQuestionPeople,
  tokenizeQuestion,
} from '../../src/tools/answer-family-date-question.js';

const member = (personId: string, displayName: string, label: string, gendered = label) => ({
  personId,
  displayName,
  relationshipLabel: label,
  genderedLabel: gendered,
  birthdayMonthDay: null,
  profilePhotoUrl: null,
  isManagedAccount: false,
  isLegacyAccount: false,
  interests: [],
  bioSummary: null,
});

const people = (question: string, members: ReturnType<typeof member>[]) => {
  const r = resolveQuestionPeople(tokenizeQuestion(question), members);
  return { ids: [...r.ids].sort(), unmatched: r.unmatched };
};

const family = [
  member('m1', 'Sarah Miller', 'parent', 'mother'),
  member('c1', 'José Ortiz', 'cousin'),
  member('c2', 'Lucia Ortiz', 'cousin'),
];

describe('list separators and name qualifiers', () => {
  it('"&" separates references ("mom & José")', () => {
    expect(people("When are mom & José's birthdays?", family).ids).toEqual(['c1', 'm1']);
  });

  it('"my cousin named José" is José only', () => {
    expect(people("When is my cousin named José's birthday?", family).ids).toEqual(['c1']);
  });

  it('"called" works the same way', () => {
    expect(people("When is my cousin called Lucia's birthday?", family).ids).toEqual(['c2']);
  });
});

describe('cousin is a recognized relationship', () => {
  const onlyMom = [member('m1', 'Sarah Miller', 'parent', 'mother')];

  it('"my cousin" with no cousins narrows to no one', () => {
    expect(people("When is my cousin's birthday?", onlyMom)).toEqual({
      ids: [],
      unmatched: ['cousin'],
    });
  });

  it('"my cousins" with no cousins narrows to no one', () => {
    expect(people("When are my cousins' birthdays?", onlyMom).ids).toEqual([]);
  });
});
