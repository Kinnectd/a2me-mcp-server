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

describe('recognized relationships that fit nobody', () => {
  const onlyMom = [member('m1', 'Sarah Miller', 'parent', 'mother')];

  it('"step mom" with no step-parent narrows to no one, never to mom', () => {
    expect(people("When is my step mom's birthday?", onlyMom)).toEqual({
      ids: [],
      unmatched: ['step-mom'],
    });
  });

  it('an unknown kinship word is reported alongside the people that did match', () => {
    expect(people("When are mom's and my uncle's birthdays?", onlyMom)).toEqual({
      ids: ['m1'],
      unmatched: ['uncle'],
    });
  });

  it('a question with no person reference leaves the filter open', () => {
    expect(people('What birthdays are coming up?', onlyMom)).toEqual({ ids: [], unmatched: [] });
  });
});

describe('list and possessive boundaries', () => {
  const family = [
    member('c1', 'José Ortiz', 'cousin'),
    member('c2', 'Lucia Ortiz', 'cousin'),
    member('m1', 'Sarah Miller', 'parent', 'mother'),
  ];

  it('"my cousins’, José’s, and mom’s" keeps every cousin', () => {
    expect(people('When are my cousins’, José’s, and mom’s birthdays?', family).ids).toEqual([
      'c1',
      'c2',
      'm1',
    ]);
  });

  it('"my cousin José" is still one person', () => {
    expect(people("When is my cousin José's birthday?", family).ids).toEqual(['c1']);
  });

  it('tokenizer marks possessive and comma boundaries', () => {
    expect(tokenizeQuestion("my cousins', josé, mom")).toEqual([
      { word: 'my', boundaryAfter: false },
      { word: 'cousins', boundaryAfter: true },
      { word: 'josé', boundaryAfter: true },
      { word: 'mom', boundaryAfter: false },
    ]);
  });
});
