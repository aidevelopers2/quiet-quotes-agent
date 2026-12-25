import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createWorkflowStateReader } from '@mastra/core/workflows';
import { describe, expect, it, vi } from 'vitest';
import type { Quote } from '../src/quotes/quote.ts';
import { fakeTwenty, makeDeal } from './fake-twenty.ts';
import { makeFolder, makeQuote } from './helpers.ts';

/** Starts the real app in this folder. A second call works like a restart: new objects, only the saved files are shared. */
const startApp = async (folder: string) => {
  vi.stubEnv('MASTRA_PROJECT_ROOT', folder);
  vi.resetModules();
  const { mastra } = await import('../src/mastra/index.ts');
  const workflow = mastra.getWorkflow('followUp');

  /** What a person would see for this run, or undefined when it is not waiting for anyone. */
  const waiting = async (runId: string) => {
    const state = await workflow.getWorkflowRunById(runId);
    return state && createWorkflowStateReader(state).getSuspendedStep()?.suspendPayload;
  };
  const draft = async (quoteId = 'q-1') => {
    const run = await workflow.createRun({ resourceId: quoteId });
    return { runId: run.runId, result: await run.start({ inputData: { quoteId } }) };
  };
  const answer = async (runId: string, resumeData: { approved: boolean; editedText?: string }) =>
    (await workflow.createRun({ runId })).resume({ step: 'approve', resumeData });

  return { mastra, waiting, draft, answer };
};

const setUp = async (...quotes: Quote[]) => {
  const files = makeFolder(quotes);
  return {
    ...files,
    ...(await startApp(files.folder)),
    stored: (): Quote[] => JSON.parse(readFileSync(files.quotesFile, 'utf8')),
  };
};

describe('before anyone has answered', () => {
  it('shows the draft and waits, with nothing written and nothing recorded', async () => {
    const { draft, waiting, quotesFile, outbox } = await setUp(makeQuote());
    const before = readFileSync(quotesFile, 'utf8');

    const { runId, result } = await draft();

    expect(result.status).toBe('suspended');
    expect(await waiting(runId)).toMatchObject({
      quote: { id: 'q-1' },
      text: expect.stringContaining('Oak staircase'),
      problems: [],
    });
    expect(existsSync(outbox)).toBe(false);
    expect(readFileSync(quotesFile, 'utf8')).toBe(before);
  });

  it('shows a draft that failed the check together with the reasons', async () => {
    const { draft, waiting } = await setUp(makeQuote({ quoteFollowUps: 2 }));
    const { runId } = await draft();
    expect(await waiting(runId)).toMatchObject({
      text: expect.stringContaining('Say yes by Friday and I can take 10% off.'),
      problems: [
        'It offers something that is not in the quote: "10% off".',
        'It sets a deadline that is not in the quote: "by Friday".',
      ],
    });
  });

  it('writes no draft for a quote that is not quiet', async () => {
    const { draft, waiting } = await setUp(makeQuote({ status: 'closed' }));
    const { runId, result } = await draft();
    expect(result).toMatchObject({ status: 'success', result: { outcome: 'not quiet', file: null } });
    expect(await waiting(runId)).toBeUndefined();
  });

  it('offers no way to record a follow-up without the workflow', async () => {
    const { mastra } = await setUp(makeQuote());
    expect(Object.keys(mastra.listTools() ?? {})).toEqual(['listQuietQuotes']);
    expect(await mastra.getAgent('followUpWriter').listTools()).toEqual({});
  });
});

describe('started by "mastra dev"', () => {
  it('uses the files of the project, although Mastra names the .mastra folder inside it', async () => {
    const { folder, outbox } = makeFolder([makeQuote()]);
    const { draft, answer } = await startApp(join(folder, '.mastra'));
    const { runId } = await draft();
    await answer(runId, { approved: true });
    expect(readdirSync(outbox)).toEqual(['q-1-follow-up-1.txt']);
  });
});

describe('approving', () => {
  it('saves the draft as it was shown and records one follow-up', async () => {
    const [quote, other] = [makeQuote(), makeQuote({ id: 'q-2' })];
    const { draft, waiting, answer, stored, outbox } = await setUp(quote, other);
    const { runId } = await draft();
    const shown = await waiting(runId);

    const result = await answer(runId, { approved: true });

    const file = join(outbox, 'q-1-follow-up-1.txt');
    expect(result).toMatchObject({ status: 'success', result: { outcome: 'saved', file } });
    expect(readFileSync(file, 'utf8')).toBe(
      `To: Marcus Bell <marcus.bell@example.com>\nSubject: Your quote: Oak staircase\n\n${shown.text}\n`,
    );
    expect(stored()).toEqual([{ ...quote, quoteFollowUps: 1, lastFollowUpAt: expect.any(String) }, other]);
    expect(Date.now() - Date.parse(stored()[0]?.lastFollowUpAt ?? '')).toBeLessThan(60_000);
  });

  it('works from the saved state after a restart', async () => {
    const { folder, draft, waiting, stored, outbox } = await setUp(makeQuote());
    const { runId } = await draft();
    const shown = await waiting(runId);

    const restarted = await startApp(folder);

    expect(await restarted.waiting(runId)).toEqual(shown);
    expect(await restarted.answer(runId, { approved: true })).toMatchObject({ result: { outcome: 'saved' } });
    expect(readdirSync(outbox)).toEqual(['q-1-follow-up-1.txt']);
    expect(stored()[0]?.quoteFollowUps).toBe(1);
  });

  it('counts only once', async () => {
    const { draft, answer, stored } = await setUp(makeQuote());
    const { runId } = await draft();
    await answer(runId, { approved: true });
    await expect(answer(runId, { approved: true })).rejects.toThrow('not suspended');
    expect(stored()[0]?.quoteFollowUps).toBe(1);
  });

  it('saves nothing when the quote changed while the draft was waiting', async () => {
    const { draft, answer, stored, quotesFile, outbox } = await setUp(makeQuote());
    const { runId } = await draft();
    writeFileSync(quotesFile, JSON.stringify([{ ...stored()[0], status: 'closed' }]));

    expect(await answer(runId, { approved: true })).toMatchObject({ result: { outcome: 'quote changed', file: null } });
    expect(existsSync(outbox)).toBe(false);
    expect(stored()[0]?.quoteFollowUps).toBe(0);
  });

  it('keeps only the first of two drafts for the same quote', async () => {
    const { draft, answer, stored, outbox } = await setUp(makeQuote());
    const [first, second] = [await draft(), await draft()];

    expect(await answer(first.runId, { approved: true })).toMatchObject({ result: { outcome: 'saved' } });
    expect(await answer(second.runId, { approved: true })).toMatchObject({ result: { outcome: 'quote changed' } });
    expect(readdirSync(outbox)).toHaveLength(1);
    expect(stored()[0]?.quoteFollowUps).toBe(1);
  });
});

describe('editing', () => {
  const editedText = 'Hi Marcus,\n\n  Any news on the oak staircase?  Happy to talk.\n\nSam';

  it('saves exactly the edited text, not the draft', async () => {
    const { draft, answer, outbox } = await setUp(makeQuote());
    const { runId } = await draft();
    expect(await answer(runId, { approved: true, editedText })).toMatchObject({ result: { outcome: 'saved' } });
    expect(readFileSync(join(outbox, 'q-1-follow-up-1.txt'), 'utf8').split('\n\n').slice(1).join('\n\n')).toBe(
      `${editedText}\n`,
    );
  });

  it('repairs a draft that failed the check', async () => {
    const { draft, answer, outbox } = await setUp(makeQuote({ quoteFollowUps: 2 }));
    const { runId } = await draft();
    expect(await answer(runId, { approved: true, editedText })).toMatchObject({ result: { outcome: 'saved' } });
    expect(readdirSync(outbox)).toEqual(['q-1-follow-up-3.txt']);
  });

  it('shows an edit once more when it brings in a mistake, then leaves the choice to the person', async () => {
    const { draft, waiting, answer, outbox } = await setUp(makeQuote());
    const { runId } = await draft();
    const cheaper = 'Hi Marcus, I can do the oak staircase for £11,900.';

    expect(await answer(runId, { approved: true, editedText: cheaper })).toMatchObject({ status: 'suspended' });
    expect(await waiting(runId)).toMatchObject({
      text: cheaper,
      problems: ['It says "£11,900", but the quote is £12,400.00.'],
    });
    expect(existsSync(outbox)).toBe(false);

    expect(await answer(runId, { approved: true })).toMatchObject({ result: { outcome: 'saved' } });
    expect(readFileSync(join(outbox, 'q-1-follow-up-1.txt'), 'utf8')).toContain(cheaper);
  });

  it('refuses an empty edit and keeps waiting', async () => {
    const { draft, waiting, answer, outbox } = await setUp(makeQuote());
    const { runId } = await draft();
    const shown = await waiting(runId);
    await expect(answer(runId, { approved: true, editedText: ' \n ' })).rejects.toThrow('The email is empty');
    expect(await waiting(runId)).toEqual(shown);
    expect(existsSync(outbox)).toBe(false);
  });
});

describe('refusing', () => {
  it('writes nothing and records nothing, even when the answer has text in it', async () => {
    const { draft, answer, quotesFile, outbox } = await setUp(makeQuote());
    const before = readFileSync(quotesFile, 'utf8');
    const { runId } = await draft();

    expect(await answer(runId, { approved: false, editedText: 'Oak staircase' })).toMatchObject({
      status: 'success',
      result: { outcome: 'refused', file: null },
    });
    expect(existsSync(outbox)).toBe(false);
    expect(readFileSync(quotesFile, 'utf8')).toBe(before);
  });
});

describe('with Twenty', () => {
  const connect = async (options = {}) => {
    const deal = makeDeal();
    const twenty = fakeTwenty([deal], options);
    vi.stubGlobal('fetch', twenty.fetch);
    vi.stubEnv('TWENTY_API_URL', 'https://crm.example.com');
    vi.stubEnv('TWENTY_API_KEY', 'test-key');
    vi.stubEnv('SENDER_NAME', 'Alex');
    const files = makeFolder();
    return { ...files, ...(await startApp(files.folder)), deal, twenty };
  };

  it('changes the opportunity only after approval', async () => {
    const { draft, answer, deal, twenty, outbox } = await connect();
    const { runId } = await draft(deal.id);
    expect(twenty.updates()).toEqual([]);

    expect(await answer(runId, { approved: true })).toMatchObject({ result: { outcome: 'saved' } });

    expect(twenty.updates()).toMatchObject([{ body: { quoteFollowUps: 1, lastFollowUpAt: expect.any(String) } }]);
    expect(readFileSync(join(outbox, `${deal.id}-follow-up-1.txt`), 'utf8')).toMatch(/\n\nAlex\n$/);
  });

  it('tries again when an update fails', async () => {
    const { draft, answer, deal, twenty } = await connect({ failedUpdates: 2 });
    const { runId } = await draft(deal.id);
    expect(await answer(runId, { approved: true })).toMatchObject({ result: { outcome: 'saved' } });
    expect(twenty.updates()).toHaveLength(3);
    expect(deal.quoteFollowUps).toBe(1);
  });

  it('ends with the reason when the follow-up cannot be recorded, and keeps the approved email', async () => {
    const { draft, answer, deal, outbox } = await connect({ failedUpdates: 3 });
    const { runId } = await draft(deal.id);
    const result = await answer(runId, { approved: true });
    expect(result).toMatchObject({ status: 'failed', error: { message: 'Twenty answered 503: Try again later' } });
    expect(readdirSync(outbox)).toHaveLength(1);
    expect(deal.quoteFollowUps).toBe(0);
  });
});
