import { createScorer } from '@mastra/core/evals';
import { z } from 'zod';
import { findProblems } from '../../quotes/check-draft.ts';
import { emailSchema } from '../../quotes/email.ts';

/**
 * The check that the workflow makes, kept by Mastra as a score for every draft: 1 when nothing was found, else 0.
 * Studio then shows how often a model gets it right. The workflow does not wait for this score.
 */
export const draftCheck = createScorer({
  id: 'draft-check',
  description:
    'Whether a draft names the job, keeps to the quoted price and promises nothing that is not in the quote.',
  type: { input: z.unknown(), output: emailSchema },
})
  .analyze(({ run }) => findProblems(run.output))
  .generateScore(({ results }) => (results.analyzeStepResult.length === 0 ? 1 : 0))
  .generateReason(({ results }) => results.analyzeStepResult.join(' ') || 'Nothing found.');
