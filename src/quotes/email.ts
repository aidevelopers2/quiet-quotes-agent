import { z } from 'zod';
import { quoteSchema } from './quote.ts';

/** A follow-up email and the quote it is about. */
export const emailSchema = z.object({ quote: quoteSchema, text: z.string() });

export type Email = z.infer<typeof emailSchema>;

/** Names come from outside, so a line break in one must not start a header of its own. */
const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** The file a person sends from: who it goes to, a subject, then the approved text exactly as it was approved. */
export const emailFile = ({ quote: { contactName, contactEmail, job }, text }: Email): string => {
  const to = contactEmail ? `${contactName ?? ''} <${contactEmail}>` : 'no address on the quote';
  return `To: ${oneLine(to)}\nSubject: ${oneLine(`Your quote: ${job}`)}\n\n${text}\n`;
};
