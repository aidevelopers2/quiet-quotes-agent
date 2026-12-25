import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { findQuiet, summarise } from '../../quotes/quiet.ts';
import { moneySchema, quoteSchema } from '../../quotes/quote.ts';
import type { QuoteSource } from '../../quotes/source.ts';

export const createListQuietQuotes = (source: QuoteSource, minDays: number) =>
  createTool({
    id: 'list-quiet-quotes',
    description:
      'Lists the sent quotes that nobody has answered, the longest silence first, with a total for each currency.',
    inputSchema: z.object({}),
    outputSchema: z.object({
      quotes: z.array(quoteSchema.extend({ daysQuiet: z.int() })),
      summary: z.object({ count: z.int(), withoutPrice: z.int(), totals: z.array(moneySchema) }),
    }),
    execute: async () => {
      const quotes = findQuiet(await source.list(), new Date(), minDays);
      return { quotes, summary: summarise(quotes) };
    },
  });
