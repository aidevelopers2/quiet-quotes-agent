import { z } from 'zod';
import { quoteSchema, type Quote } from './quote.ts';
import type { QuoteSource } from './source.ts';

const PAGE_SIZE = 200;

type TwentyOptions = {
  /** https://api.twenty.com, or the address of a self-hosted workspace. */
  url: string;
  apiKey: string;
  /** The stages that mean won or lost. Every workspace names its own. */
  closedStages: string[];
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
};

const text = z.string().nullish();

const opportunitySchema = z.object({
  id: z.string(),
  name: text,
  stage: text,
  amount: z.object({ amountMicros: z.coerce.number().nullish(), currencyCode: text }).nullish(),
  company: z.object({ name: text }).nullish(),
  pointOfContact: z
    .object({
      name: z.object({ firstName: text, lastName: text }).nullish(),
      emails: z.object({ primaryEmail: text }).nullish(),
    })
    .nullish(),
  quoteSentAt: z.string().nullable(),
  quoteFollowUps: z.number().nullable(),
  lastFollowUpAt: z.string().nullable(),
});

const errorSchema = z.object({ messages: z.array(z.string()) });

const toQuote = (deal: z.infer<typeof opportunitySchema>, closedStages: string[]): Quote => {
  const { amount, pointOfContact: contact } = deal;
  return {
    id: deal.id,
    job: deal.name?.trim() || 'Untitled',
    customer: deal.company?.name ?? '',
    contactName: [contact?.name?.firstName, contact?.name?.lastName].filter(Boolean).join(' ') || null,
    contactEmail: contact?.emails?.primaryEmail || null,
    // A price of zero means nobody filled it in.
    amount:
      amount?.amountMicros && amount.currencyCode
        ? { micros: amount.amountMicros, currency: amount.currencyCode }
        : null,
    status: deal.stage && closedStages.includes(deal.stage) ? 'closed' : 'open',
    quoteSentAt: deal.quoteSentAt,
    quoteFollowUps: deal.quoteFollowUps ?? 0,
    lastFollowUpAt: deal.lastFollowUpAt,
  };
};

const parseJson = (body: string): unknown => {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
};

/** Quotes kept as opportunities in Twenty, read and updated over its REST API. */
export const twentyQuotes = ({
  url,
  apiKey,
  closedStages,
  timeoutMs = 15_000,
  fetch = globalThis.fetch,
}: TwentyOptions): QuoteSource => {
  const base = url.replace(/\/+$/, '');
  const quote = opportunitySchema.transform((deal) => toQuote(deal, closedStages)).pipe(quoteSchema);
  const pageAnswer = z.object({
    data: z.object({ opportunities: z.array(quote) }),
    pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: text }),
  });
  const singleAnswer = z.object({ data: z.object({ opportunity: quote.nullable() }) });

  const send = async (path: string, change?: object): Promise<{ response: Response; body: unknown }> => {
    try {
      const response = await fetch(`${base}/rest/opportunities${path}`, {
        method: change ? 'PATCH' : 'GET',
        headers: { authorization: `Bearer ${apiKey}`, ...(change && { 'content-type': 'application/json' }) },
        body: change && JSON.stringify(change),
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { response, body: parseJson(await response.text()) };
    } catch (cause) {
      const timedOut = cause instanceof Error && cause.name === 'TimeoutError';
      const problem = timedOut ? `did not answer within ${timeoutMs / 1000} seconds` : 'could not be reached';
      throw new Error(`Twenty ${problem} (${base})`, { cause });
    }
  };

  const request = async <Answer extends z.ZodType>(
    answer: Answer,
    path: string,
    change?: object,
  ): Promise<z.output<Answer>> => {
    const { response, body } = await send(path, change);
    if (!response.ok) {
      const reason = errorSchema.safeParse(body).data?.messages.join('. ') || response.statusText;
      throw new Error(`Twenty answered ${response.status}: ${reason}`);
    }
    const parsed = answer.safeParse(body);
    if (!parsed.success) {
      throw new Error(`Twenty sent an answer this app cannot read:\n${z.prettifyError(parsed.error)}`);
    }
    return parsed.data;
  };

  return {
    name: `Twenty (${base})`,

    list: async () => {
      const quotes: Quote[] = [];
      const seen = new Set<string>();
      const query = new URLSearchParams({ depth: '1', limit: `${PAGE_SIZE}`, filter: 'quoteSentAt[is]:NOT_NULL' });
      while (true) {
        const { data, pageInfo } = await request(pageAnswer, `?${query}`);
        quotes.push(...data.opportunities);
        if (!pageInfo.hasNextPage) return quotes;
        // Stops here if the place to go on from is missing or never moves, instead of asking for ever.
        if (!pageInfo.endCursor || seen.has(pageInfo.endCursor)) {
          throw new Error('Twenty has more quotes but did not say how to reach them');
        }
        seen.add(pageInfo.endCursor);
        query.set('starting_after', pageInfo.endCursor);
      }
    },

    get: async (id) => {
      const { data } = await request(singleAnswer, `/${encodeURIComponent(id)}?depth=1`);
      if (!data.opportunity) throw new Error(`Twenty has no opportunity ${id}`);
      return data.opportunity;
    },

    // Only the status is checked. What Twenty sends back after an update is not needed.
    recordFollowUp: async ({ quoteId, ...changes }) => {
      await request(z.unknown(), `/${encodeURIComponent(quoteId)}`, changes);
    },
  };
};
