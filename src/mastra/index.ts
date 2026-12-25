import { Mastra } from '@mastra/core';
import { ConsoleLogger } from '@mastra/core/logger';
import { LibSQLStore } from '@mastra/libsql';
import { settings } from '../settings.ts';
import { createFollowUpWriter } from './agents/follow-up-writer.ts';
import { standInModel } from './agents/stand-in-model.ts';
import { draftCheck } from './scorers/draft-check.ts';
import { createListQuietQuotes } from './tools/list-quiet-quotes.ts';
import { createFollowUpWorkflow } from './workflows/follow-up.ts';

const { source, outbox, minDays, signOff, model, database } = settings;

export const mastra = new Mastra({
  agents: { followUpWriter: createFollowUpWriter(model ?? standInModel) },
  tools: { listQuietQuotes: createListQuietQuotes(source, minDays) },
  workflows: { followUp: createFollowUpWorkflow({ source, outbox, minDays, signOff }) },
  scorers: { draftCheck },
  // Drafts that wait for an answer are kept here, so they survive a restart.
  storage: new LibSQLStore({ id: 'quiet-quotes', url: database }),
  logger: new ConsoleLogger({ level: 'warn' }),
});
