import { expect, it } from 'vitest';
import { earliestAllocation } from '../line-summary';

it('includes backdated receipt values when booked later', () => {
  expect(earliestAllocation({
    allocations: [{created_at:'2026-12-17T12:00:00Z'}],
    realised_fx: {lines: [{realised_on:'2026-11-25'}, {realised_on:'2026-11-20'}]}
  })).toBe('2026-11-20');
});
it('retains reversed allocation history if earlier and null when empty', () => {
  expect(earliestAllocation({reversed_allocations: [{created_at:'2026-11-03T00:00:00Z'}],realised_fx:{lines:[{realised_on:'2026-11-20'}]}})).toBe('2026-11-03');
  expect(earliestAllocation({})).toBeNull();
});
