import type { Money, Quote } from './quote.ts';

export const DEFAULT_QUIET_DAYS = 7;
const MAX_FOLLOW_UPS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole days since the quote or the last follow-up, whichever is later.
 * Null when the quote does not need a follow-up: not sent, closed, contacted lately or already followed up three times.
 */
export const daysQuiet = (quote: Quote, now: Date, minDays = DEFAULT_QUIET_DAYS): number | null => {
  if (!quote.quoteSentAt || quote.status === 'closed' || quote.quoteFollowUps >= MAX_FOLLOW_UPS) return null;
  const lastContact = Math.max(Date.parse(quote.quoteSentAt), Date.parse(quote.lastFollowUpAt ?? quote.quoteSentAt));
  // A day is 24 hours, so time zones and clock changes make no difference.
  const days = Math.floor((now.getTime() - lastContact) / DAY_MS);
  return days >= minDays ? days : null;
};

/** The quotes that need a follow-up, the longest silence first. */
export const findQuiet = (
  quotes: Quote[],
  now: Date,
  minDays = DEFAULT_QUIET_DAYS,
): (Quote & { daysQuiet: number })[] =>
  quotes
    .flatMap((quote) => {
      const days = daysQuiet(quote, now, minDays);
      return days === null ? [] : [{ ...quote, daysQuiet: days }];
    })
    .sort((a, b) => b.daysQuiet - a.daysQuiet);

/** How many quotes there are and what they add up to in each currency. A missing price is counted, never guessed. */
export const summarise = (quotes: Quote[]): { count: number; withoutPrice: number; totals: Money[] } => {
  const totals = new Map<string, number>();
  for (const { amount } of quotes) {
    if (amount) totals.set(amount.currency, (totals.get(amount.currency) ?? 0) + amount.micros);
  }
  return {
    count: quotes.length,
    withoutPrice: quotes.filter((quote) => !quote.amount).length,
    totals: [...totals].map(([currency, micros]) => ({ micros, currency })),
  };
};
