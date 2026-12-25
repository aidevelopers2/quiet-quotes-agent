import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { quoteSchema, type Quote } from './quote.ts';
import type { QuoteSource } from './source.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

const readQuotes = (file: string): Quote[] => {
  const quotes = z.array(quoteSchema).safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!quotes.success) throw new Error(`${file} has a quote this app cannot read:\n${z.prettifyError(quotes.error)}`);
  return quotes.data;
};

/** Writes a second file and swaps it in, so a crash half way cannot leave a broken list. */
const writeQuotes = (file: string, quotes: Quote[]): void => {
  writeFileSync(`${file}.new`, `${JSON.stringify(quotes, null, 2)}\n`);
  renameSync(`${file}.new`, file);
};

/** Quotes kept in one JSON file. Good for trying things out and for tests. */
export const jsonQuotes = (file: string): QuoteSource => {
  const find = (quotes: Quote[], id: string): Quote => {
    const quote = quotes.find((candidate) => candidate.id === id);
    if (!quote) throw new Error(`There is no quote ${id} in ${file}`);
    return quote;
  };

  return {
    name: file,
    list: async () => readQuotes(file),
    get: async (id) => find(readQuotes(file), id),
    // Reads and writes without a pause in between, so two approvals at once cannot undo each other.
    recordFollowUp: async ({ quoteId, ...changes }) => {
      const quotes = readQuotes(file);
      Object.assign(find(quotes, quoteId), changes);
      writeQuotes(file, quotes);
    },
  };
};

/**
 * Makes the working copy of the sample, once. The sample itself never changes.
 * Every date moves by the same number of days, so the newest quote is always one day old.
 */
export const copySample = (sample: string, file: string, now = new Date()): string => {
  if (existsSync(file)) return file;
  const quotes = readQuotes(sample);
  const newest = Math.max(...quotes.flatMap(({ quoteSentAt }) => (quoteSentAt ? [Date.parse(quoteSentAt)] : [])));
  const shift = (Math.floor((now.getTime() - newest) / DAY_MS) - 1) * DAY_MS;
  const move = (date: string | null) => date && new Date(Date.parse(date) + shift).toISOString();
  writeQuotes(
    file,
    quotes.map((quote) => ({
      ...quote,
      quoteSentAt: move(quote.quoteSentAt),
      lastFollowUpAt: move(quote.lastFollowUpAt),
    })),
  );
  return file;
};
