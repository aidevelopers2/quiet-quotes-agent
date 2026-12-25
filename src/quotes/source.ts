import { z } from 'zod';
import type { Quote } from './quote.ts';

/** The values to store, not a "+1", so writing the same follow-up twice changes nothing. */
export const followUpSchema = z.object({
  quoteId: z.string(),
  quoteFollowUps: z.int().positive(),
  lastFollowUpAt: z.iso.datetime(),
});

export type FollowUp = z.infer<typeof followUpSchema>;

/** Where quotes are read from and where follow-ups are recorded. */
export type QuoteSource = {
  /** Shown to the person, so they know whose quotes they are looking at. */
  name: string;
  /** Every quote that was sent. It may return more, the quiet rules pick from it. */
  list(): Promise<Quote[]>;
  /** Throws when there is no such quote. */
  get(id: string): Promise<Quote>;
  recordFollowUp(followUp: FollowUp): Promise<void>;
};
