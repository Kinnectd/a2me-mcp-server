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

const ids = (question: string, members: ReturnType<typeof member>[]) =>
  [...resolveQuestionPeople(tokenizeQuestion(question), members).ids].sort();

describe('relationship qualified by a name', () => {
  // Margaret has gender on record; Ruth does not.
  const family = [
    member('g1', 'Margaret Miller', 'grandparent', 'grandmother'),
    member('g2', 'Ruth Miller', 'grandparent'),
    member('gg', 'Edna Miller', 'great-grandparent'),
  ];

  it('"grandma Ruth" is Ruth even when another grandparent is a recorded grandmother', () => {
    expect(ids("When is my grandma Ruth's birthday?", family)).toEqual(['g2']);
  });

  it('a mislabelled phrase still means the named person, never a union', () => {
    expect(ids("When is my grandma Edna's birthday?", family)).toEqual(['gg']);
  });

  it('separate references are still combined', () => {
    expect(ids("When are grandma's and Edna's birthdays?", family)).toEqual(['g1', 'gg']);
  });

  it('among people who share a name, a recorded gender still wins', () => {
    const twoRuths = [
      member('r1', 'Ruth Miller', 'grandparent', 'grandmother'),
      member('r2', 'Ruth Park', 'grandparent'),
    ];
    expect(ids("When is my grandma Ruth's birthday?", twoRuths)).toEqual(['r1']);
  });
});
