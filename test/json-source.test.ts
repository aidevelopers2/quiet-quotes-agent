import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { copySample, jsonQuotes } from '../src/quotes/json-source.ts';
import { findQuiet } from '../src/quotes/quiet.ts';
import { DAY_MS, makeFolder, makeQuote } from './helpers.ts';

const sample = resolve('data/sample-quotes.json');

it('records a follow-up on the right quote and leaves the rest alone', async () => {
  const other = makeQuote({ id: 'q-2', job: 'Bakery counter' });
  const { quotesFile } = makeFolder([makeQuote(), other]);
  const source = jsonQuotes(quotesFile);

  await source.recordFollowUp({ quoteId: 'q-1', quoteFollowUps: 1, lastFollowUpAt: '2026-04-10T12:00:00.000Z' });

  expect(await source.get('q-1')).toMatchObject({
    job: 'Oak staircase',
    quoteFollowUps: 1,
    lastFollowUpAt: '2026-04-10T12:00:00.000Z',
  });
  expect(await source.get('q-2')).toEqual(other);
});

it('keeps both follow-ups when two are recorded at the same time', async () => {
  const { quotesFile } = makeFolder([makeQuote({ id: 'q-1' }), makeQuote({ id: 'q-2' })]);
  const source = jsonQuotes(quotesFile);
  const lastFollowUpAt = '2026-04-10T12:00:00.000Z';

  await Promise.all(
    ['q-1', 'q-2'].map((quoteId) => source.recordFollowUp({ quoteId, quoteFollowUps: 1, lastFollowUpAt })),
  );

  expect((await source.list()).map((quote) => quote.quoteFollowUps)).toEqual([1, 1]);
});

it('says which quote is missing', async () => {
  const { quotesFile } = makeFolder([makeQuote()]);
  await expect(jsonQuotes(quotesFile).get('q-9')).rejects.toThrow('There is no quote q-9');
});

it('says what is wrong with a file it cannot read', async () => {
  const { quotesFile } = makeFolder([makeQuote()]);
  writeFileSync(quotesFile, JSON.stringify([{ ...makeQuote(), id: '../../secrets', quoteSentAt: 'last week' }]));
  const list = jsonQuotes(quotesFile).list();
  await expect(list).rejects.toThrow(/at \[0\]\.id/);
  await expect(list).rejects.toThrow(/at \[0\]\.quoteSentAt/);
});

it('has a sample of at least 14 quotes with example.com addresses only', async () => {
  const quotes = await jsonQuotes(sample).list();
  expect(quotes.length).toBeGreaterThanOrEqual(14);
  expect(new Set(quotes.map(({ id }) => id)).size).toBe(quotes.length);
  for (const { contactEmail } of quotes) expect(contactEmail).toMatch(/@example\.com$/);
});

it('copies the sample once, with fresh dates, and never changes the sample', async () => {
  const { quotesFile } = makeFolder();
  const before = readFileSync(sample, 'utf8');
  const now = new Date('2031-07-15T08:00:00Z');

  const source = jsonQuotes(copySample(sample, quotesFile, now));
  const original = await jsonQuotes(sample).list();
  const copy = await source.list();

  // Every date moved by the same whole number of days, so the silences stay as they were.
  const moved = copy.flatMap(({ quoteSentAt }, index) => {
    const from = original[index]?.quoteSentAt;
    return quoteSentAt && from ? [(Date.parse(quoteSentAt) - Date.parse(from)) / DAY_MS] : [];
  });
  expect(new Set(moved).size).toBe(1);
  expect(Number.isInteger(moved[0])).toBe(true);
  expect(findQuiet(copy, now)).toHaveLength(9);

  await source.recordFollowUp({ quoteId: 'q-1001', quoteFollowUps: 2, lastFollowUpAt: now.toISOString() });
  copySample(sample, quotesFile, now);
  expect((await source.get('q-1001')).quoteFollowUps).toBe(2);
  expect(readFileSync(sample, 'utf8')).toBe(before);
});
