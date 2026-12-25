import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { findProblems } from '../../quotes/check-draft.ts';
import { emailFile, emailSchema } from '../../quotes/email.ts';
import { daysQuiet } from '../../quotes/quiet.ts';
import { quoteSchema } from '../../quotes/quote.ts';
import { followUpSchema, type QuoteSource } from '../../quotes/source.ts';
import { followUpPrompt } from '../agents/follow-up-writer.ts';
import { draftCheck } from '../scorers/draft-check.ts';
import { createRecordFollowUp } from '../tools/record-follow-up.ts';

/** What the person sees while the workflow waits. */
export const draftSchema = emailSchema.extend({ problems: z.array(z.string()) });

/** What the person answers. Studio shows the descriptions next to the form. */
export const answerSchema = z.object({
  approved: z.boolean().describe('Save this email to the outbox'),
  editedText: z
    .string()
    .regex(/\S/, 'The email is empty')
    .optional()
    .describe('Leave empty to approve the draft as it is'),
});

const resultSchema = z.object({
  outcome: z.enum(['saved', 'refused', 'quote changed', 'not quiet']),
  file: z.string().nullable(),
});

type Result = z.infer<typeof resultSchema>;

const nothingSaved = (outcome: Result['outcome']): Result => ({ outcome, file: null });

type Options = { source: QuoteSource; outbox: string; minDays: number; signOff: string };

/** One quote, one draft, one decision by a person. Nothing is written or recorded before that decision. */
export const createFollowUpWorkflow = ({ source, outbox, minDays, signOff }: Options) => {
  const findQuote = createStep({
    id: 'find-quote',
    inputSchema: z.object({ quoteId: z.string() }),
    outputSchema: z.object({ quote: quoteSchema, days: z.int() }),
    execute: async ({ inputData, bail }) => {
      const quote = await source.get(inputData.quoteId);
      const days = daysQuiet(quote, new Date(), minDays);
      return days === null ? bail(nothingSaved('not quiet')) : { quote, days };
    },
  });

  const writeDraft = createStep({
    id: 'write-draft',
    inputSchema: findQuote.outputSchema,
    outputSchema: emailSchema,
    scorers: { draftCheck: { scorer: draftCheck, sampling: { type: 'ratio', rate: 1 } } },
    execute: async ({ inputData: { quote, days }, mastra }) => {
      const { text } = await mastra.getAgentById('follow-up-writer').generate(followUpPrompt(quote, days, signOff));
      return { quote, text: text.trim() };
    },
  });

  const checkDraft = createStep({
    id: 'check-draft',
    inputSchema: emailSchema,
    outputSchema: draftSchema,
    execute: async ({ inputData }) => ({ ...inputData, problems: findProblems(inputData) }),
  });

  const approve = createStep({
    id: 'approve',
    inputSchema: draftSchema,
    suspendSchema: draftSchema,
    resumeSchema: answerSchema,
    outputSchema: emailSchema,
    execute: async ({ inputData, suspendData, resumeData, suspend, bail }) => {
      const shown = suspendData ?? inputData;
      if (!resumeData) return suspend(shown);
      if (!resumeData.approved) return bail(nothingSaved('refused'));

      const email = { quote: shown.quote, text: resumeData.editedText ?? shown.text };
      const problems = findProblems(email);
      // An edit can bring in a mistake of its own, so it is shown once more before it counts as approved.
      if (email.text !== shown.text && problems.length > 0) return suspend({ ...email, problems });
      return email;
    },
  });

  const saveToOutbox = createStep({
    id: 'save-to-outbox',
    inputSchema: emailSchema,
    outputSchema: z.object({ file: z.string(), followUp: followUpSchema }),
    retries: 2,
    execute: async ({ inputData: email, bail }) => {
      const { quote } = email;
      // The draft may have waited for days. If anything about the quote changed, the email no longer fits.
      if (!isDeepStrictEqual(await source.get(quote.id), quote)) return bail(nothingSaved('quote changed'));

      const quoteFollowUps = quote.quoteFollowUps + 1;
      const file = join(outbox, `${quote.id}-follow-up-${quoteFollowUps}.txt`);
      await mkdir(outbox, { recursive: true });
      await writeFile(file, emailFile(email));
      return { file, followUp: { quoteId: quote.id, quoteFollowUps, lastFollowUpAt: new Date().toISOString() } };
    },
  });

  return createWorkflow({
    id: 'follow-up',
    description: 'Drafts a follow-up for one quiet quote and waits for a person to approve, edit or refuse it.',
    inputSchema: findQuote.inputSchema,
    outputSchema: resultSchema,
  })
    .then(findQuote)
    .then(writeDraft)
    .then(checkDraft)
    .then(approve)
    .then(saveToOutbox)
    .map(async ({ inputData }) => inputData.followUp)
    .then(createStep(createRecordFollowUp(source), { retries: 2 }))
    .map(async ({ getStepResultAsync }) => ({
      outcome: 'saved' as const,
      file: (await getStepResultAsync(saveToOutbox)).file,
    }))
    .commit();
};
