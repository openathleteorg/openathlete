import { commitmentEnd } from './club-plan.service';

describe('commitmentEnd', () => {
  const start = new Date('2026-03-15T10:00:00Z');

  it('ends the first year of a plan on its anniversary', () => {
    expect(commitmentEnd(start, new Date('2026-12-09T00:00:00Z'))).toEqual(
      new Date('2027-03-15T10:00:00Z'),
    );
  });

  it('renews the commitment by year once one is over', () => {
    expect(commitmentEnd(start, new Date('2027-03-15T10:00:00Z'))).toEqual(
      new Date('2028-03-15T10:00:00Z'),
    );
    expect(commitmentEnd(start, new Date('2029-01-01T00:00:00Z'))).toEqual(
      new Date('2029-03-15T10:00:00Z'),
    );
  });
});
