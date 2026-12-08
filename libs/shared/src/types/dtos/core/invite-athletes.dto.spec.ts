import { describe, expect, it } from 'vitest';

import {
  MAX_BULK_INVITATIONS,
  inviteAthletesSchema,
  parseEmailList,
} from './invite-athletes.dto';

describe('parseEmailList', () => {
  it('refuses an overlong cell at once, without scanning it', () => {
    const cell = `${'"'.repeat(50_000)}a@example.com`;
    const started = Date.now();
    const parsed = parseEmailList(`${cell} ok@example.com`);
    expect(Date.now() - started).toBeLessThan(200);
    expect(parsed.valid).toEqual(['ok@example.com']);
    expect(parsed.invalid).toHaveLength(1);
  });

  it('reads one address per line, or separated by commas, semicolons and spaces', () => {
    const parsed = parseEmailList(
      'a@example.com\nb@example.com, c@example.com; d@example.com e@example.com\r\nf@example.com',
    );
    expect(parsed.valid).toEqual([
      'a@example.com',
      'b@example.com',
      'c@example.com',
      'd@example.com',
      'e@example.com',
      'f@example.com',
    ]);
    expect(parsed.invalid).toEqual([]);
    expect(parsed.duplicates).toEqual([]);
  });

  it('reads a pasted spreadsheet or CSV, skipping names and headers', () => {
    const parsed = parseEmailList(
      'Name\tEmail\nJane Doe\tjane@example.com\n"Joe Bloggs","joe@example.com"\nAnn <Ann@Example.com>',
    );
    expect(parsed.valid).toEqual([
      'jane@example.com',
      'joe@example.com',
      'ann@example.com',
    ]);
    expect(parsed.invalid).toEqual([]);
  });

  it('lowercases, merges duplicates and lists them once', () => {
    const parsed = parseEmailList(
      'A@example.com a@example.com\na@EXAMPLE.com b@example.com',
    );
    expect(parsed.valid).toEqual(['a@example.com', 'b@example.com']);
    expect(parsed.duplicates).toEqual(['a@example.com']);
  });

  it('flags entries with an @ that are not addresses', () => {
    const parsed = parseEmailList('ok@example.com, broken@, @nope.com x@y');
    expect(parsed.valid).toEqual(['ok@example.com']);
    expect(parsed.invalid).toEqual(['broken@', '@nope.com', 'x@y']);
  });

  it('strips mailto: prefixes', () => {
    expect(parseEmailList('mailto:a@example.com').valid).toEqual([
      'a@example.com',
    ]);
  });

  it('returns nothing for an empty paste', () => {
    expect(parseEmailList('  \n ,; ')).toEqual({
      valid: [],
      invalid: [],
      duplicates: [],
    });
  });
});

describe('inviteAthletesSchema', () => {
  it('trims, lowercases and merges addresses', () => {
    expect(
      inviteAthletesSchema.parse({
        emails: [' A@example.com ', 'a@example.com', 'b@example.com'],
      }),
    ).toEqual({ emails: ['a@example.com', 'b@example.com'] });
  });

  it('keeps entries that are not addresses, for the API to report them', () => {
    expect(
      inviteAthletesSchema.parse({ emails: ['not-an-email'] }).emails,
    ).toEqual(['not-an-email']);
  });

  it('refuses an empty list', () => {
    expect(inviteAthletesSchema.safeParse({ emails: [] }).success).toBe(false);
    expect(inviteAthletesSchema.safeParse({ emails: ['  '] }).success).toBe(
      false,
    );
  });

  it(`refuses more than ${MAX_BULK_INVITATIONS} distinct addresses`, () => {
    const emails = (n: number) =>
      Array.from({ length: n }, (_, i) => `a${i}@example.com`);
    expect(
      inviteAthletesSchema.safeParse({ emails: emails(MAX_BULK_INVITATIONS) })
        .success,
    ).toBe(true);
    expect(
      inviteAthletesSchema.safeParse({
        emails: emails(MAX_BULK_INVITATIONS + 1),
      }).success,
    ).toBe(false);
  });

  it('counts duplicates once against the limit', () => {
    const emails = Array.from(
      { length: MAX_BULK_INVITATIONS * 2 },
      (_, i) => `a${i % 3}@example.com`,
    );
    expect(inviteAthletesSchema.parse({ emails }).emails).toHaveLength(3);
  });
});
