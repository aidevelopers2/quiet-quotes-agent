import type { MastraModelConfig } from '@mastra/core/llm';

type Model = Extract<MastraModelConfig, { specificationVersion: 'v4' }>;
type Prompt = Parameters<Model['doGenerate']>[0]['prompt'];

/** Reads one "Name: value" line of the prompt. */
const fact = (prompt: string, name: string): string => new RegExp(`^${name}: (.*)$`, 'm').exec(prompt)?.[1] ?? '';

const write = (messages: Prompt): string => {
  const prompt = messages
    .flatMap((message) => (message.role === 'user' ? message.content : []))
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('\n');
  const [firstName] = fact(prompt, 'Contact').split(' ');
  const followUps = Number(fact(prompt, 'Follow-ups so far'));
  const price = fact(prompt, 'Price');

  const opening = followUps === 0 ? 'I sent you our quote' : 'I last wrote to you about our quote';
  const sentences = [`${opening} for "${fact(prompt, 'Job')}" ${fact(prompt, 'Days of silence')} days ago.`];
  if (price) sentences.push(`It came to ${price}.`);
  // Wrong on purpose, so there is always a draft for the check to catch.
  if (followUps === 2) sentences.push('Say yes by Friday and I can take 10% off.');

  return [
    `Hi ${firstName || 'there'},`,
    sentences.join(' '),
    'Is there anything you would like me to change or explain?',
    fact(prompt, 'Sign off as'),
  ].join('\n\n');
};

const finishReason = { unified: 'stop', raw: undefined } as const;
const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

/** Fills in a fixed text, so everything runs without a key or a bill. It is not an AI model. */
export const standInModel: Model = {
  specificationVersion: 'v4',
  provider: 'stand-in',
  modelId: 'fixed-text',
  supportedUrls: {},
  doGenerate: async ({ prompt }) => ({
    content: [{ type: 'text', text: write(prompt) }],
    finishReason,
    usage,
    warnings: [],
  }),
  // Only used when someone chats with the writer in Studio.
  doStream: async ({ prompt }) => ({
    stream: ReadableStream.from([
      { type: 'text-start', id: 'draft' } as const,
      { type: 'text-delta', id: 'draft', delta: write(prompt) } as const,
      { type: 'text-end', id: 'draft' } as const,
      { type: 'finish', finishReason, usage } as const,
    ]),
  }),
};
