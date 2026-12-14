import { describe, it, expect } from 'vitest';
import { daysUntilMonthDay } from '../../src/client/a2me-api-client.js';

// Feb 29 dates are celebrated on Feb 28 in non-leap years, on Feb 29 in leap years,
// never on Mar 1 (kinnectd-core RecurringDates).
describe('daysUntilMonthDay leap-day rule', () => {
  it('counts a Feb 29 date to Feb 28 in a non-leap year', () => {
    expect(daysUntilMonthDay('02-29', new Date(Date.UTC(2027, 1, 20)))).toBe(8);
  });
  it('is today on Feb 28 of a non-leap year', () => {
    expect(daysUntilMonthDay('02-29', new Date(Date.UTC(2027, 1, 28)))).toBe(0);
  });
  it('counts to Feb 29 in a leap year, not Feb 28', () => {
    expect(daysUntilMonthDay('02-29', new Date(Date.UTC(2028, 1, 28)))).toBe(1);
  });
  it('rolls over to next year once passed, clamped when next year is not leap', () => {
    // Mar 1 2028 → next celebration Feb 28 2029
    expect(daysUntilMonthDay('02-29', new Date(Date.UTC(2028, 2, 1)))).toBe(364);
  });
  it('leaves ordinary dates alone', () => {
    expect(daysUntilMonthDay('12-28', new Date(Date.UTC(2026, 11, 9)))).toBe(19);
  });
});
