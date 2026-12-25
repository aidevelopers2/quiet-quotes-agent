import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';
import type { Quote } from '../src/quotes/quote.ts';

export const DAY_MS = 24 * 60 * 60 * 1000;

export const daysAgo = (days: number): string => new Date(Date.now() - days * DAY_MS).toISOString();

/** An open quote that has been quiet for ten days. Each test changes only what it is about. */
export const makeQuote = (changes: Partial<Quote> = {}): Quote => ({
  id: 'q-1',
  job: 'Oak staircase',
  customer: 'Wrenhollow Primary School',
  contactName: 'Marcus Bell',
  contactEmail: 'marcus.bell@example.com',
  amount: { micros: 12_400_000_000, currency: 'GBP' },
  status: 'open',
  quoteSentAt: daysAgo(10),
  quoteFollowUps: 0,
  lastFollowUpAt: null,
  ...changes,
});

/** A project folder of its own for one test, with these quotes in it. The odd name is on purpose: such folders exist. */
export const makeFolder = (quotes: Quote[] = []) => {
  const folder = mkdtempSync(join(tmpdir(), 'quiet quotes 100% #1 '));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, '.data'));
  const quotesFile = join(folder, '.data', 'quotes.json');
  if (quotes.length > 0) writeFileSync(quotesFile, JSON.stringify(quotes));
  return { folder, quotesFile, outbox: join(folder, 'outbox') };
};
