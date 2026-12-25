import { z } from 'zod';

/** Millionths of the currency unit, so amounts stay whole numbers: £4,850 is 4850000000. */
export const moneySchema = z.object({
  micros: z.int().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/, 'Use a three-letter code such as GBP'),
});

const instant = z.iso.datetime({ offset: true });

/** One quote, whatever system it came from. In Twenty the last three fields have the same names. */
export const quoteSchema = z.object({
  /** Also used in file names, so nothing that could point to another folder. */
  id: z.string().regex(/^[\w-]+$/, 'Use only letters, digits, - and _'),
  job: z.string().min(1),
  customer: z.string(),
  contactName: z.string().nullable(),
  contactEmail: z.string().nullable(),
  amount: moneySchema.nullable(),
  status: z.enum(['open', 'closed']),
  quoteSentAt: instant.nullable(),
  quoteFollowUps: z.int().nonnegative(),
  lastFollowUpAt: instant.nullable(),
});

export type Money = z.infer<typeof moneySchema>;
export type Quote = z.infer<typeof quoteSchema>;

export const formatMoney = ({ micros, currency }: Money): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(micros / 1_000_000);
