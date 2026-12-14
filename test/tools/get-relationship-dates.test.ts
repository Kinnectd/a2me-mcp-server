import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getRelationshipDates,
  describePartnership,
  formatPartnershipDate,
} from '../../src/tools/get-relationship-dates.js';
import { answerFamilyDateQuestion } from '../../src/tools/answer-family-date-question.js';
import { A2MeApiClient } from '../../src/client/a2me-api-client.js';
import type { PartnershipRecord } from '../../src/types/index.js';

vi.mock('../../src/auth/auth-context.js', () => ({
  requireAuth: () => ({ userId: 'user-001', displayName: 'Alex Walker', isAuthenticated: true }),
}));

afterEach(() => vi.restoreAllMocks());

const base: PartnershipRecord = {
  partnerId: 'person-003',
  partnerName: 'Robert Walker',
  partnerDeceased: false,
  partnerType: 'MARRIED',
  ended: false,
  dating: null,
  engaged: null,
  married: null,
  endedOn: null,
  facts: null,
};
const parse = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

describe('get_relationship_dates', () => {
  it('answers a full wedding date (mock data), through the dedicated tool', async () => {
    const out = parse(await getRelationshipDates({ personName: 'mom' }));
    const rel = out.relationships[0];
    expect(rel.married).toBe('June 20, 1985');
    expect(rel.anniversaryMonthDay).toBe('June 20');
    expect(rel.summary).toContain('Together since September 1, 1982');
  });

  it('answers "when did my parents get married?" through answer_family_date_question', async () => {
    const out = parse(
      await answerFamilyDateQuestion({ question: 'When did my parents get married?' }),
    );
    expect(out.relationships[0].married).toBe('June 20, 1985');
  });

  it('does not treat "celebrate together" birthday questions as couple questions', async () => {
    const out = parse(
      await answerFamilyDateQuestion({
        question: "When are mom's birthday and dad's birthday so we can celebrate together?",
      }),
    );
    expect(out.relationships).toBeUndefined();
    expect(out.matchedDates).toBeDefined();
  });

  it('says so, rather than answering for someone else, when the couple cannot be identified', async () => {
    const out = parse(await answerFamilyDateQuestion({ question: 'When did I get married?' }));
    expect(out.relationships).toBeUndefined();
    expect(out.message).toContain('whose relationship');
  });

  it('does not need the upcoming-dates endpoint to answer a wedding question', async () => {
    const spy = vi.spyOn(A2MeApiClient.prototype, 'getUpcomingDates');
    await answerFamilyDateQuestion({ question: 'When did my parents get married?' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('keeps upcoming-list wedding questions on the upcoming-dates path', async () => {
    for (const q of [
      'What wedding events are coming up next month?',
      'What wedding anniversaries are coming up?',
    ]) {
      const out = parse(await answerFamilyDateQuestion({ question: q }));
      expect(out.matchedDates).toBeDefined();
      expect(out.message).toBeUndefined();
    }
  });

  it('does not answer for mom alone when the explicit second person is not in the family', async () => {
    const out = parse(
      await answerFamilyDateQuestion({ question: 'When did mom and Zelda get married?' }),
    );
    expect(out.relationships).toBeUndefined();
    expect(out.message).toContain('Zelda'.toLowerCase());
  });

  it('lets "engaged and married" milestones through to the lookup', async () => {
    const out = parse(
      await answerFamilyDateQuestion({ question: 'When did mom get engaged and married?' }),
    );
    expect(out.relationships).toBeDefined();
  });

  it('a year-only date shows only the year and never a day', async () => {
    const out = parse(await getRelationshipDates({ personName: 'Sarah' }));
    const rel = out.relationships[0];
    expect(rel.married).toBe('2015');
    expect(rel.anniversaryMonthDay).toBeNull();
    expect(JSON.stringify(out)).not.toContain('January');
  });

  it('formats month-only dates as month and year', () => {
    expect(formatPartnershipDate({ date: '2019-06-01', precision: 'MONTH' })).toBe('June 2019');
    const a = describePartnership('A', false, {
      ...base,
      married: { date: '2019-06-01', precision: 'MONTH' },
    });
    expect(a.married).toBe('June 2019');
    expect(a.anniversaryMonthDay).toBeNull();
  });

  it('says when no date is on record and does not guess', () => {
    const a = describePartnership('A', false, base);
    expect(a.summary).toContain('no wedding date is on record');
    expect(a.summary).toContain('No relationship dates are on record');
    expect(a.married).toBeNull();
    expect(a.missing).toContain('wedding date');
  });

  it('an ended relationship is never current and has no anniversary', () => {
    const a = describePartnership('A', false, {
      ...base,
      partnerType: 'DIVORCED',
      ended: true,
      married: { date: '2019-05-04', precision: 'DAY' },
      endedOn: { date: '2024-01-01', precision: 'YEAR' },
      facts: { marriedFromYear: 2019, marriedToYear: 2024, marriedDurationYears: 5 },
    });
    expect(a.status).toBe('ended');
    expect(a.anniversaryMonthDay).toBeNull();
    expect(a.summary).toContain('recorded as ended in 2024');
    expect(a.summary).toContain('Married 2019 to 2024 (5 years)');
    expect(a.summary).not.toMatch(/\bare married\b/);
  });

  it('ended with no end date on record does not invent one', () => {
    const a = describePartnership('A', false, { ...base, partnerType: 'DIVORCED', ended: true });
    expect(a.endedOn).toBeNull();
    expect(a.summary).toContain('recorded as ended.');
  });

  it('a deceased partner is past tense and the anniversary would have been', () => {
    const a = describePartnership('A', false, {
      ...base,
      partnerDeceased: true,
      married: { date: '1985-06-20', precision: 'DAY' },
      facts: { marriedYears: 30, togetherYears: 32, pastTense: true },
    });
    expect(a.aPartnerHasDied).toBe(true);
    expect(a.summary).toContain('were married');
    expect(a.summary).toContain('would have been June 20');
    expect(a.summary).not.toMatch(/\bare married\b|anniversary is/);
  });

  it('a person who has died is past tense (roster legacy flag)', async () => {
    const out = parse(await getRelationshipDates({ personName: 'grandma' }));
    expect(out.message ?? out.relationships[0].summary).toBeDefined();
    const a = describePartnership('Margaret', true, base);
    expect(a.aPartnerHasDied).toBe(true);
  });

  it('shows nothing for a relationship the api did not return (private or absent)', async () => {
    vi.spyOn(A2MeApiClient.prototype, 'getPartnerships').mockResolvedValue([]);
    const out = parse(await getRelationshipDates({ personName: 'mom' }));
    expect(out.relationships).toBeUndefined();
    expect(out.message).toContain('No partner or relationship dates are on record');
  });

  it('asking about a named couple with no match says so', async () => {
    const out = parse(await getRelationshipDates({ personName: 'mom', otherPersonName: 'Sarah' }));
    expect(out.message).toContain('No relationship between');
  });

  it('never surfaces a quiet placeholder, as the subject or as the partner', async () => {
    const roster = await new A2MeApiClient('', '').getFamilyMembersDetailed('user-001');
    const quiet = (id: string) =>
      roster.map((m) => (m.personId === id ? { ...m, isQuietPlaceholder: true } : m));
    const spy = vi.spyOn(A2MeApiClient.prototype, 'getFamilyMembersDetailed');
    spy.mockResolvedValue(quiet('person-002'));
    const asSubject = parse(await getRelationshipDates({ personName: 'Linda' }));
    expect(asSubject.relationships).toBeUndefined();
    expect(asSubject.message).toContain('No relationship dates are on record');

    spy.mockResolvedValue(quiet('person-003'));
    const asPartner = parse(await getRelationshipDates({ personName: 'Linda' }));
    expect(asPartner.relationships).toBeUndefined();
  });

  it('leaks no contact details', async () => {
    const raw = (await getRelationshipDates({ personName: 'mom' })).content[0].text;
    expect(raw).not.toMatch(/@|phone|email/i);
  });
});
