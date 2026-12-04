import { describe, it, expect } from 'vitest';
import {
  resolvePersonReference,
  resolveRelationshipReference,
  getMessageContext,
  kinshipScore,
} from '../../src/resolver/family-context-resolver.js';

// kinnectd-api labels relatives with neutral kinship and only gives a gendered word when the
// person's gender is on record (both fields carry the neutral word otherwise).
const family = [
  {
    personId: 'g1',
    displayName: 'Margaret Miller',
    relationshipLabel: 'grandparent',
    genderedLabel: 'grandparent',
  },
  {
    personId: 'g2',
    displayName: 'Walter Miller',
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
    personId: 's1',
    displayName: 'Ava Miller',
    relationshipLabel: 'sibling',
    genderedLabel: 'sister',
  },
  {
    personId: 's2',
    displayName: 'Leo Miller',
    relationshipLabel: 'sibling',
    genderedLabel: 'brother',
  },
  {
    personId: 'gg',
    displayName: 'Ruth Miller',
    relationshipLabel: 'great-grandparent',
    genderedLabel: 'great-grandparent',
  },
  {
    personId: 'n1',
    displayName: 'Mia Miller',
    relationshipLabel: 'niece/nephew',
    genderedLabel: 'niece/nephew',
  },
];
const me = 'self';

describe('everyday kinship words over neutral labels', () => {
  it('"mom" finds the only parent', () => {
    const r = resolvePersonReference(me, 'my mom', family);
    expect(r.ambiguous).toBe(false);
    expect(r.matches.map((m) => m.displayName)).toEqual(['Sarah Miller']);
    expect(r.matches[0].relationshipLabel).toBe('parent'); // never restated as "mother"
  });

  it('"grandma" with two grandparents and no gender on record asks instead of guessing', () => {
    const r = resolvePersonReference(me, 'my grandmother', family);
    expect(r.ambiguous).toBe(true);
    expect(r.matches.map((m) => m.personId).sort()).toEqual(['g1', 'g2']);
    expect(r.suggestion).toContain('Margaret Miller');
  });

  it('uses gender when it is on record', () => {
    expect(resolvePersonReference(me, 'my sister', family).matches.map((m) => m.personId)).toEqual([
      's1',
    ]);
    expect(resolvePersonReference(me, 'bro', family).matches.map((m) => m.personId)).toEqual([
      's2',
    ]);
  });

  it('keeps generations apart ("grandma" is not a great-grandparent, "great grandma" is)', () => {
    expect(kinshipScore(family[5], 'grandma')).toBe(0);
    const r = resolvePersonReference(me, 'great grandma', family);
    expect(r.matches.map((m) => m.personId)).toEqual(['gg']);
  });

  it('"nephew" matches a niece/nephew', () => {
    expect(resolvePersonReference(me, 'my nephew', family).matches[0]?.personId).toBe('n1');
  });

  it('resolveRelationshipReference lists every candidate when ambiguous', () => {
    const r = resolveRelationshipReference(me, 'grandpa', family);
    expect(r.ambiguous).toBe(true);
    expect(r.matches).toHaveLength(2);
  });

  it('message context for "mom" resolves over neutral labels', () => {
    const ctx = getMessageContext(me, 'mom', 'birthday', undefined, family);
    expect(ctx?.resolvedPerson.displayName).toBe('Sarah Miller');
  });
});

describe('review follow-ups', () => {
  it('two people tied at the top are ambiguous even at full confidence', () => {
    const two = [
      {
        personId: 'a',
        displayName: 'Ann Lee',
        relationshipLabel: 'grandparent',
        genderedLabel: 'grandmother',
      },
      {
        personId: 'b',
        displayName: 'Bea Lee',
        relationshipLabel: 'grandparent',
        genderedLabel: 'grandmother',
      },
    ];
    expect(resolvePersonReference(me, 'grandma', two).ambiguous).toBe(true);
  });

  it('a recorded gender that disagrees is never matched by partial fallback', () => {
    const niece = [
      {
        personId: 'n',
        displayName: 'Nia Lee',
        relationshipLabel: 'niece/nephew',
        genderedLabel: 'niece',
      },
    ];
    expect(resolvePersonReference(me, 'nephew', niece).matches).toHaveLength(0);
  });

  it('unknown words such as "constructor" return no match instead of throwing', () => {
    expect(resolvePersonReference(me, 'constructor', family).matches).toHaveLength(0);
  });

  it('"brother in law" still matches a brother-in-law label', () => {
    const inLaw = [
      { personId: 'i', displayName: 'James Chen', relationshipLabel: 'brother-in-law' },
    ];
    expect(resolvePersonReference(me, 'brother in law', inLaw).matches[0]?.personId).toBe('i');
  });
});

describe('review round 2', () => {
  it('resolveRelationshipReference accepts "brother in law"', () => {
    const inLaw = [
      { personId: 'i', displayName: 'James Chen', relationshipLabel: 'brother-in-law' },
    ];
    expect(resolveRelationshipReference(me, 'brother in law', inLaw).matches[0]?.personId).toBe(
      'i',
    );
  });
});
