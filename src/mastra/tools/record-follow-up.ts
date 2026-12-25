import { createTool } from '@mastra/core/tools';
import { followUpSchema, type QuoteSource } from '../../quotes/source.ts';

/**
 * Used as a step of the follow-up workflow, after a person has approved.
 * It is left off the Mastra instance on purpose, so nothing can call it directly and skip that approval.
 */
export const createRecordFollowUp = (source: QuoteSource) =>
  createTool({
    id: 'record-follow-up',
    description: 'Stores how many follow-ups a quote has had and when the last one was approved.',
    inputSchema: followUpSchema,
    outputSchema: followUpSchema,
    execute: async (followUp) => {
      await source.recordFollowUp(followUp);
      return followUp;
    },
  });
