import { describe, expect, it } from 'vitest';
import { twentyQuotes } from '../src/quotes/twenty-source.ts';
import { fakeTwenty, makeDeal } from './fake-twenty.ts';

const connect = (fetch: typeof globalThis.fetch, options = {}) =>
  twentyQuotes({
    url: 'https://crm.example.com/',
    apiKey: 'test-key',
    closedStages: ['CUSTOMER', 'LOST'],
    fetch,
    ...options,
  });

/** Always gives the same answer, whatever is asked. */
const always = (body: string, init?: ResponseInit) => connect(async () => new Response(body, init));

describe('reading', () => {
  it('turns an opportunity into a quote', async () => {
    const deal = makeDeal();
    expect(await connect(fakeTwenty([deal]).fetch).list()).toEqual([
      {
        id: deal.id,
        job: 'Oak staircase',
        customer: 'Wrenhollow Primary School',
        contactName: 'Marcus Bell',
        contactEmail: 'marcus.bell@example.com',
        amount: { micros: 12_400_000_000, currency: 'GBP' },
        status: 'open',
        quoteSentAt: deal.quoteSentAt,
        quoteFollowUps: 0,
        lastFollowUpAt: null,
      },
    ]);
  });

  it('copes with everything that can be empty in a CRM', async () => {
    const empty = {
      name: '',
      stage: null,
      amount: { amountMicros: null, currencyCode: '' },
      company: null,
      pointOfContact: null,
      quoteFollowUps: null,
    };
    expect(await connect(fakeTwenty([makeDeal(empty)]).fetch).list()).toMatchObject([
      {
        job: 'Untitled',
        customer: '',
        contactName: null,
        contactEmail: null,
        amount: null,
        status: 'open',
        quoteFollowUps: 0,
      },
    ]);
  });

  it('reads large amounts that arrive as text', async () => {
    const amount = { amountMicros: '7315500000', currencyCode: 'EUR' };
    expect(await connect(fakeTwenty([makeDeal({ amount })]).fetch).list()).toMatchObject([
      { amount: { micros: 7_315_500_000, currency: 'EUR' } },
    ]);
  });

  it('treats the stages it is given as closed', async () => {
    const deals = ['PROPOSAL', 'CUSTOMER', 'LOST'].map((stage, index) => makeDeal({ id: `deal-${index}`, stage }));
    expect((await connect(fakeTwenty(deals).fetch).list()).map(({ status }) => status)).toEqual([
      'open',
      'closed',
      'closed',
    ]);
  });

  it('follows every page, in order', async () => {
    const deals = Array.from({ length: 7 }, (_, index) => makeDeal({ id: `deal-${index}` }));
    const twenty = fakeTwenty(deals, { pageSize: 3 });

    expect((await connect(twenty.fetch).list()).map(({ id }) => id)).toEqual(deals.map(({ id }) => id));
    expect(twenty.requests.map(({ url }) => url.searchParams.get('starting_after'))).toEqual([
      null,
      'deal-2',
      'deal-5',
    ]);
    expect(twenty.requests[2]?.url.searchParams.get('filter')).toBe('quoteSentAt[is]:NOT_NULL');
  });

  it('gets one quote, and says so when it does not exist', async () => {
    const source = connect(fakeTwenty([makeDeal({ id: 'deal-1' })]).fetch);
    expect(await source.get('deal-1')).toMatchObject({ id: 'deal-1', job: 'Oak staircase' });
    await expect(source.get('deal-2')).rejects.toThrow('Twenty answered 404: Record not found');
  });

  it('keeps an id inside its own part of the address', async () => {
    const twenty = fakeTwenty([]);
    await expect(connect(twenty.fetch).get('../people/1?x=')).rejects.toThrow();
    expect(twenty.requests[0]?.url.pathname).toBe('/rest/opportunities/..%2Fpeople%2F1%3Fx%3D');
  });
});

describe('recording', () => {
  it('stores the count and the date on that opportunity and nothing else', async () => {
    const twenty = fakeTwenty([makeDeal({ id: 'deal-1' }), makeDeal({ id: 'deal-2' })]);
    const source = connect(twenty.fetch);
    const lastFollowUpAt = '2026-04-10T12:00:00.000Z';

    await source.recordFollowUp({ quoteId: 'deal-1', quoteFollowUps: 1, lastFollowUpAt });

    expect(twenty.requests).toMatchObject([{ method: 'PATCH', body: { quoteFollowUps: 1, lastFollowUpAt } }]);
    expect(await source.get('deal-1')).toMatchObject({ quoteFollowUps: 1, lastFollowUpAt });
    expect(await source.get('deal-2')).toMatchObject({ quoteFollowUps: 0, lastFollowUpAt: null });
  });
});

describe('when something is wrong', () => {
  it('passes on what Twenty says, without the key', async () => {
    const error = await connect(fakeTwenty([]).fetch, { apiKey: 'wrong-key' })
      .list()
      .catch((cause: Error) => cause);
    expect(error).toEqual(new Error('Twenty answered 401: Token invalid.'));
  });

  it('gives the status when an error page has no message', async () => {
    const source = always('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' });
    await expect(source.list()).rejects.toThrow('Twenty answered 502: Bad Gateway');
  });

  it.each([
    ['a web page', '<html>Sign in</html>'],
    ['another shape', '{"data":{"people":[]}}'],
    [
      'a broken quote',
      JSON.stringify({
        data: { opportunities: [makeDeal({ quoteSentAt: 'soon' })] },
        pageInfo: { hasNextPage: false },
      }),
    ],
    [
      'no custom fields',
      JSON.stringify({
        data: { opportunities: [makeDeal({ quoteSentAt: undefined })] },
        pageInfo: { hasNextPage: false },
      }),
    ],
  ])('refuses %s instead of an answer', async (_, body) => {
    await expect(always(body).list()).rejects.toThrow('Twenty sent an answer this app cannot read');
  });

  it('gives up on a server that does not answer', async () => {
    const silent: typeof globalThis.fetch = (_, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
    await expect(connect(silent, { timeoutMs: 20 }).list()).rejects.toThrow(
      'Twenty did not answer within 0.02 seconds',
    );
  });

  it('gives up on a server that cannot be reached', async () => {
    const source = connect(async () => Promise.reject(new TypeError('fetch failed')));
    await expect(source.list()).rejects.toThrow('Twenty could not be reached (https://crm.example.com)');
  });

  it.each([null, 'same-place'])('stops when the next page is always %s', async (endCursor) => {
    const source = always(JSON.stringify({ data: { opportunities: [] }, pageInfo: { hasNextPage: true, endCursor } }));
    await expect(source.list()).rejects.toThrow('Twenty has more quotes but did not say how to reach them');
  });
});
