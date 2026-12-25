import { mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { copySample, jsonQuotes } from './quotes/json-source.ts';
import { DEFAULT_QUIET_DAYS } from './quotes/quiet.ts';
import type { QuoteSource } from './quotes/source.ts';
import { twentyQuotes } from './quotes/twenty-source.ts';

/** Reads settings from the environment. An empty value, as in a fresh copy of .env.example, counts as not set. */
const read = <Schema extends z.ZodType>(schema: Schema): z.output<Schema> => {
  const filled = Object.entries(process.env).filter(([, value]) => value?.trim());
  const settings = schema.safeParse(Object.fromEntries(filled));
  if (!settings.success) throw new Error(`Check your settings, see .env.example:\n${z.prettifyError(settings.error)}`);
  return settings.data;
};

const env = read(
  z.object({
    FOLLOW_UP_MODEL: z.string().includes('/', 'Write it as provider/model').optional(),
    SENDER_NAME: z.string().default('Sam, Hazelby Joinery'),
    QUIET_DAYS: z.coerce.number().int().positive().default(DEFAULT_QUIET_DAYS),
    TWENTY_API_URL: z.url().optional(),
  }),
);

// Mastra runs its server from another folder and names the project here. `mastra dev` names the .mastra folder inside it.
const root = process.env.MASTRA_PROJECT_ROOT ?? process.cwd();
const project = basename(root) === '.mastra' ? dirname(root) : root;
const data = join(project, '.data');
mkdirSync(data, { recursive: true });

const openQuotes = (): QuoteSource => {
  if (!env.TWENTY_API_URL) {
    return jsonQuotes(copySample(join(project, 'data', 'sample-quotes.json'), join(data, 'quotes.json')));
  }
  // Real customers must not get the sign-off of the made-up firm, so SENDER_NAME is needed here.
  const twenty = read(
    z.object({
      TWENTY_API_KEY: z.string(),
      SENDER_NAME: z.string(),
      TWENTY_CLOSED_STAGES: z.string().default('CUSTOMER'),
    }),
  );
  return twentyQuotes({
    url: env.TWENTY_API_URL,
    apiKey: twenty.TWENTY_API_KEY,
    closedStages: twenty.TWENTY_CLOSED_STAGES.split(',').map((stage) => stage.trim()),
  });
};

export const settings = {
  source: openQuotes(),
  /** Without a model, the stand-in writes the drafts. */
  model: env.FOLLOW_UP_MODEL,
  signOff: env.SENDER_NAME,
  minDays: env.QUIET_DAYS,
  database: pathToFileURL(join(data, 'mastra.db')).href,
  outbox: join(project, 'outbox'),
};
