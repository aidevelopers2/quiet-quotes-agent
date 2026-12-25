import { describe, expect, it } from 'vitest';
import { daysQuiet, findQuiet, summarise } from '../src/quotes/quiet.ts';
import { makeQuote } from './helpers.ts';

const now = new Date('2026-04-10T12:00:00Z');

describe('daysQuiet', () => {
  it('counts from exactly seven days, not a moment before', () => {
    expect(daysQuiet(makeQuote({ quoteSentAt: '2026-04-03T12:00:00Z' }), now)).toBe(7);
    expect(daysQuiet(makeQuote({ quoteSentAt: '2026-04-03T12:00:00.001Z' }), now)).toBeNull();
  });

  it('uses the number of days it is given', () => {
    const quote = makeQuote({ quoteSentAt: '2026-04-07T12:00:00Z' });
    expect(daysQuiet(quote, now, 3)).toBe(3);
    expect(daysQuiet(quote, now, 4)).toBeNull();
  });

  it('starts again after a follow-up', () => {
    const quote = makeQuote({ quoteSentAt: '2026-03-01T12:00:00Z', quoteFollowUps: 1 });
    expect(daysQuiet({ ...quote, lastFollowUpAt: '2026-04-05T12:00:00Z' }, now)).toBeNull();
    expect(daysQuiet({ ...quote, lastFollowUpAt: '2026-04-02T12:00:00Z' }, now)).toBe(8);
  });

  it('starts again when the quote itself was sent a second time after the follow-up', () => {
    const quote = makeQuote({
      quoteSentAt: '2026-04-08T12:00:00Z',
      quoteFollowUps: 1,
      lastFollowUpAt: '2026-03-20T12:00:00Z',
    });
    expect(daysQuiet(quote, now)).toBeNull();
  });

  it('allows a third follow-up but not a fourth', () => {
    const quote = makeQuote({ quoteSentAt: '2026-02-01T12:00:00Z', lastFollowUpAt: '2026-03-01T12:00:00Z' });
    expect(daysQuiet({ ...quote, quoteFollowUps: 2 }, now)).toBe(40);
    expect(daysQuiet({ ...quote, quoteFollowUps: 3 }, now)).toBeNull();
  });

  it('leaves out closed deals, quotes never sent and dates in the future', () => {
    expect(daysQuiet(makeQuote({ quoteSentAt: '2026-03-01T12:00:00Z', status: 'closed' }), now)).toBeNull();
    expect(daysQuiet(makeQuote({ quoteSentAt: null }), now)).toBeNull();
    expect(daysQuiet(makeQuote({ quoteSentAt: '2026-05-01T12:00:00Z' }), now)).toBeNull();
  });

  it('compares moments, not calendar days, across time zones', () => {
    // The same moment written in Tokyo, London and New York.
    for (const quoteSentAt of ['2026-04-03T21:00:00+09:00', '2026-04-03T13:00:00+01:00', '2026-04-03T08:00:00-04:00']) {
      expect(daysQuiet(makeQuote({ quoteSentAt }), now)).toBe(7);
    }
    // Still 3 April in New York, but only six and a half days ago.
    expect(daysQuiet(makeQuote({ quoteSentAt: '2026-04-03T20:00:00-04:00' }), now)).toBeNull();
  });
});

describe('findQuiet', () => {
  it('keeps the quiet quotes and puts the longest silence first', () => {
    const quotes = [
      makeQuote({ id: 'nine', quoteSentAt: '2026-04-01T12:00:00Z' }),
      makeQuote({ id: 'yesterday', quoteSentAt: '2026-04-09T12:00:00Z' }),
      makeQuote({ id: 'twenty', quoteSentAt: '2026-03-21T12:00:00Z' }),
    ];
    expect(findQuiet(quotes, now).map(({ id, daysQuiet: days }) => [id, days])).toEqual([
      ['twenty', 20],
      ['nine', 9],
    ]);
  });
});

describe('summarise', () => {
  it('adds up each currency on its own and counts missing prices', () => {
    const priced = (micros: number, currency: string) => makeQuote({ amount: { micros, currency } });
    const quotes = [
      priced(100_100_000, 'GBP'),
      priced(200_200_000, 'GBP'),
      priced(50_000_000, 'EUR'),
      makeQuote({ amount: null }),
    ];
    expect(summarise(quotes)).toEqual({
      count: 4,
      withoutPrice: 1,
      totals: [
        { micros: 300_300_000, currency: 'GBP' },
        { micros: 50_000_000, currency: 'EUR' },
      ],
    });
  });

  it('is empty for no quotes', () => {
    expect(summarise([])).toEqual({ count: 0, withoutPrice: 0, totals: [] });
  });
});
