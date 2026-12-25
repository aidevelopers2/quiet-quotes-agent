import { daysAgo } from './helpers.ts';

type Deal = Record<string, unknown> & { id: string };

const answer = (body: unknown, status = 200): Response => Response.json(body, { status });

/** An opportunity as Twenty sends it, quiet for ten days. */
export const makeDeal = (changes: Record<string, unknown> = {}): Deal => ({
  id: '0b7c6d1e-0001-4000-8000-000000000001',
  name: 'Oak staircase',
  stage: 'PROPOSAL',
  amount: { amountMicros: 12_400_000_000, currencyCode: 'GBP' },
  company: { name: 'Wrenhollow Primary School' },
  pointOfContact: {
    name: { firstName: 'Marcus', lastName: 'Bell' },
    emails: { primaryEmail: 'marcus.bell@example.com' },
  },
  quoteSentAt: daysAgo(10),
  quoteFollowUps: 0,
  lastFollowUpAt: null,
  ...changes,
});

/**
 * Twenty's REST API for opportunities, kept in memory. It follows the published documentation:
 * the paths, the paging and the shape of the answers. It is a stand-in, not a copy of the real server.
 */
export const fakeTwenty = (deals: Deal[], { pageSize = 60, failedUpdates = 0 } = {}) => {
  const requests: { method: string; url: URL; body: unknown }[] = [];

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    requests.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (new Headers(init?.headers).get('authorization') !== 'Bearer test-key') {
      return answer({ statusCode: 401, messages: ['Token invalid.'], error: 'UNAUTHENTICATED' }, 401);
    }

    const [, id] = /^\/rest\/opportunities(?:\/(.+))?$/.exec(url.pathname) ?? [];
    if (!id) {
      const from = deals.findIndex((deal) => deal.id === url.searchParams.get('starting_after')) + 1;
      const page = deals.slice(from, from + Math.min(pageSize, Number(url.searchParams.get('limit'))));
      return answer({
        data: { opportunities: page },
        pageInfo: {
          hasNextPage: from + page.length < deals.length,
          startCursor: page[0]?.id,
          endCursor: page.at(-1)?.id,
        },
        totalCount: deals.length,
      });
    }
    const deal = deals.find((candidate) => candidate.id === id);
    if (!deal) return answer({ statusCode: 404, messages: ['Record not found'], error: 'NOT_FOUND' }, 404);
    if (method === 'PATCH') {
      if (updates().length <= failedUpdates) {
        return answer({ statusCode: 503, messages: ['Try again later'], error: 'UNAVAILABLE' }, 503);
      }
      Object.assign(deal, requests.at(-1)?.body);
    }
    return answer({ data: { opportunity: deal } });
  };

  const updates = () => requests.filter(({ method }) => method === 'PATCH');

  return { fetch, requests, updates };
};
