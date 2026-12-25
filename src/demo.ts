import { relative } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs, styleText } from 'node:util';
import { isValidationError } from '@mastra/core/tools';
import { createWorkflowStateReader } from '@mastra/core/workflows';
import type { z } from 'zod';
import { mastra } from './mastra/index.ts';
import { draftSchema, type answerSchema } from './mastra/workflows/follow-up.ts';
import { formatMoney } from './quotes/quote.ts';
import { settings } from './settings.ts';

type Draft = z.infer<typeof draftSchema>;
type Answer = z.infer<typeof answerSchema>;

const { values: options } = parseArgs({ options: { answer: { type: 'string' } } });
if (options.answer && !['yes', 'no'].includes(options.answer)) throw new Error('Use --answer yes or --answer no.');

const reader = createInterface({ input: process.stdin });
const lines = reader[Symbol.asyncIterator]();

/** The next line that was typed. Undefined when the input has ended. */
const readLine = async (question: string): Promise<string | undefined> => {
  process.stdout.write(question);
  const { value, done } = await lines.next();
  return done ? undefined : value;
};

const readEdit = async (): Promise<string | undefined> => {
  const text: string[] = [];
  let line = await readLine('Type the new text. Finish with a line that is only a full stop.\n');
  while (line !== undefined && line !== '.') {
    text.push(line);
    line = await readLine('');
  }
  return line === undefined ? undefined : text.join('\n');
};

/** Asks until there is a clear answer. Undefined when the input has ended. */
const ask = async (draft: Draft): Promise<Answer | undefined> => {
  const question = '\nSave this email to the outbox? yes / edit / no: ';
  if (options.answer) {
    // Without a person to decide, a draft that failed the check is never approved.
    const approved = options.answer === 'yes' && draft.problems.length === 0;
    console.log(`${question}${approved ? 'yes' : 'no'}`);
    return { approved };
  }
  while (true) {
    const answer = (await readLine(question))?.trim().toLowerCase();
    if (answer === undefined) return undefined;
    if (answer === 'yes') return { approved: true };
    if (answer === 'no') return { approved: false };
    if (answer === 'edit') {
      const editedText = await readEdit();
      if (editedText === undefined) return undefined;
      if (editedText.trim()) return { approved: true, editedText };
    }
  }
};

const show = ({ text, problems }: Draft): void => {
  console.log(`\n${text.replace(/^(?=.)/gm, '    ')}\n`);
  if (problems.length === 0) return console.log(styleText('green', 'Check: nothing found.'));
  console.log(styleText('yellow', 'Check: look at this before you decide.'));
  for (const problem of problems) console.log(`  - ${problem}`);
};

const workflow = mastra.getWorkflow('followUp');

/** Takes one quote from draft to decision. Undefined when the input ended first: the draft then stays saved. */
const followUp = async (quoteId: string) => {
  const { runs } = await workflow.listWorkflowRuns({ resourceId: quoteId, status: 'suspended' });
  const waiting = runs[0];
  const run = await workflow.createRun({ resourceId: quoteId, runId: waiting?.runId });
  if (waiting) console.log('This draft was waiting from last time.');

  let result = waiting ? undefined : await run.start({ inputData: { quoteId } });
  while (!result || result.status === 'suspended') {
    const state = await workflow.getWorkflowRunById(run.runId);
    const draft = draftSchema.parse(state && createWorkflowStateReader(state).getSuspendedStep()?.suspendPayload);
    show(draft);
    const answer = await ask(draft);
    if (!answer) return undefined;
    result = await run.resume({ step: 'approve', resumeData: answer });
  }
  if (result.status === 'failed') throw new Error(`Stopped at ${quoteId}: ${result.error.message}`);
  if (result.status !== 'success') throw new Error(`The run ended as ${result.status}.`);
  return result.result;
};

const list = await mastra.getTool('listQuietQuotes').execute?.({}, {});
if (!list || isValidationError(list)) throw new Error('Could not list the quotes.');
const { quotes, summary } = list;
const standIn =
  'stand-in, a fixed text and no AI. It gets some drafts wrong on purpose. Set FOLLOW_UP_MODEL to use a real model.';

console.log(`Quotes: ${settings.source.name}`);
console.log(`Writer: ${settings.model ?? standIn}`);
console.log(`Quiet for ${settings.minDays} days or more: ${summary.count}`);
console.log(
  `Worth: ${summary.totals.map(formatMoney).join(', ') || 'nothing'}, ${summary.withoutPrice} without a price`,
);

const count = { saved: 0, refused: 0, 'quote changed': 0, 'not quiet': 0 };
for (const [index, quote] of quotes.entries()) {
  const facts = [
    quote.job,
    quote.customer,
    quote.amount && formatMoney(quote.amount),
    `quiet for ${quote.daysQuiet} days`,
  ];
  console.log(`\n${styleText('bold', `${index + 1} of ${quotes.length}  ${facts.filter(Boolean).join(' | ')}`)}`);
  const result = await followUp(quote.id);
  if (!result) {
    console.log('\nStopped. This draft is saved and waits for your answer.');
    break;
  }
  count[result.outcome] += 1;
  console.log(result.file ? `Saved as ${relative(process.cwd(), result.file)}` : `Nothing saved: ${result.outcome}.`);
}
reader.close();
console.log(`\n${count.saved} saved to the outbox, ${count.refused} refused. No email was sent.`);
