# Quiet quotes agent

Finds the quotes you sent that nobody answered, writes a short follow-up email for each one, and waits for you to say yes, edit it or say no.

![Sent quotes are read, the quiet ones get a draft, the draft is checked, and then everything waits until a person says yes, edits it or says no.](docs/how-it-works.svg)

It never sends an email itself. It is built with [Mastra](https://mastra.ai): an agent writes, a tool lists the quotes, and a workflow keeps the order and stops for your answer.

## Run it in two minutes

You need Node 22.18 or newer. You do not need a key or an account.

```sh
npm install
npm run demo
```

The demo reads 16 made-up quotes, finds the 9 quiet ones and asks you about each draft. This is the second one:

```
2 of 9  Oak staircase, east entrance | Wrenhollow Primary School | £12,400.00 | quiet for 15 days

    Hi Marcus,

    I last wrote to you about our quote for "Oak staircase, east entrance" 15 days ago. It came to £12,400.00. Say yes by Friday and I can take 10% off.

    Is there anything you would like me to change or explain?

    Sam, Hazelby Joinery

Check: look at this before you decide.
  - It offers something that is not in the quote: "10% off".
  - It sets a deadline that is not in the quote: "by Friday".

Save this email to the outbox? yes / edit / no:
```

Without a key, a stand-in writes the drafts. It fills in a fixed text, it is not AI, and it gets two of the nine wrong on purpose so that you can see the check at work.

To answer without a person, for example in a script, use `npm run demo -- --answer yes`. A draft that failed the check is never approved this way.

To start again, delete the folders `.data` and `outbox`.

## Use a real model

Copy `.env.example` to `.env`. Set `FOLLOW_UP_MODEL` to any [model Mastra supports](https://mastra.ai/models), written as `provider/model`, and add the key of that provider:

```sh
FOLLOW_UP_MODEL=anthropic/claude-haiku-5-5
ANTHROPIC_API_KEY=your-key
```

The names, job and price in each quiet quote are then sent to that provider.

## How the approval step works

Every quote gets its own run of [the follow-up workflow](src/mastra/workflows/follow-up.ts):

1. **find-quote** reads the quote and stops if it is not quiet any more.
2. **write-draft** asks the agent for an email. The agent has no tools, so it can only write.
3. **check-draft** looks for mistakes with plain code, not with AI: 90 words or more, the wrong job, a price that is not the quoted price, a discount or a deadline that is not in the quote, or a gap such as `[name]`.
4. **approve** stops the run and shows you the draft with everything the check found. The run is saved in `.data/mastra.db`, so you can close the program and answer another day.
5. **save-to-outbox** reads the quote once more. If anything about it changed while the draft was waiting, nothing is saved. If not, the email becomes a text file in `outbox/`.
6. **record-follow-up** stores the new number of follow-ups and the date with the quote. It tries three times. If that fails, the run ends with the reason and the email stays in the outbox.

| Your answer | In the outbox                      | With the quote                                 |
| ----------- | ---------------------------------- | ---------------------------------------------- |
| yes         | the draft as you saw it            | one more follow-up                             |
| edit        | your text, exactly as you typed it | one more follow-up                             |
| no          | nothing                            | nothing, so the quote comes up again next time |

The check advises and you decide. You can say yes to a draft that failed it. If your own edit fails it, you see the reasons once, and a second yes saves your text.

From your own code it looks like this:

```ts
const workflow = mastra.getWorkflow('followUp');

const run = await workflow.createRun();
await run.start({ inputData: { quoteId: 'q-1002' } }); // stops at "approve"

// Later, in the same process or in another one:
const waiting = await workflow.createRun({ runId: run.runId });
await waiting.resume({ step: 'approve', resumeData: { approved: true, editedText: 'Hi Marcus, ...' } });
```

`npm run dev` starts Mastra Studio, where you can run the same workflow by hand and see a score for every draft: how often does a model pass the check?

## Connect Twenty

Quotes can come from [Twenty](https://twenty.com), an open source CRM, instead of the sample file.

1. Add three fields to opportunities. The quick way is to install [Quiet Quotes](https://github.com/aidevelopers2/twenty-quiet-quotes), a small Twenty app that brings them. Then set its **Most follow-ups per quote** to 0, because its own daily job counts follow-ups too.

   To add them by hand, go to **Settings → Data Model → Opportunities**. The API names must be exactly these:

   | API name         | Type          | Meaning                        |
   | ---------------- | ------------- | ------------------------------ |
   | `quoteSentAt`    | Date and Time | when the quote went out        |
   | `quoteFollowUps` | Number        | how many follow-ups it has had |
   | `lastFollowUpAt` | Date and Time | when the last one was approved |

2. Go to **Settings → Developers** and create an API key. Its role must be able to read and edit opportunities, and to read companies and people.
3. Fill in `.env`:

   ```sh
   TWENTY_API_URL=https://api.twenty.com
   TWENTY_API_KEY=your-key
   TWENTY_CLOSED_STAGES=CUSTOMER
   SENDER_NAME="Your name, your company"
   ```

   With your own server, use its address. `TWENTY_CLOSED_STAGES` lists the stages that mean won or lost, separated by commas.

4. Run `npm run demo` again.

It reads the opportunities where `quoteSentAt` is filled in. It changes two fields, `quoteFollowUps` and `lastFollowUpAt`, on one opportunity at a time, and only after your approval.

To read quotes from another system, write your own [QuoteSource](src/quotes/source.ts): a name and three functions, list, get and recordFollowUp.

## What it does not do

- It does not send email. A follow-up counts from the moment you approve it, so send what is in the outbox.
- It does not read your inbox. If a customer has already answered, say no to the draft or close the deal.
- It does not run on a schedule. You start it.
- It has no login. Mastra Studio runs on your own computer. Add [authentication](https://mastra.ai/docs/auth/overview) before you put it on a server.
- It does not write to anyone more than three times about one quote.
- The check knows common English phrases and prices with a currency or a thousands comma. It cannot catch every mistake, so read the draft.
- The app talks to no other service than your model provider and Twenty, and only when you set them up. Mastra itself sends anonymous usage data. `MASTRA_TELEMETRY_DISABLED=1` turns that off.

## What has been tested

`npm test` runs without a key and without a live service. It covers the quiet rules at their edges, the check, both sources, and the whole workflow on the real Mastra engine with a real database file: yes, edit, no, a restart, a quote that changes while its draft waits, and a failed update. The demo is tested as a separate program that is closed and started again. GitHub runs all of this for every push to `main`.

Tried by hand on 25 December 2026:

- **A real Twenty server**, version 2.75 on a test machine. The agent read 228 quotes over two pages, read and updated a single one, and ran the whole demo. A second run found nothing left to do.
- **Drafts from a real model.** Claude Haiku 5.5 wrote the nine sample drafts. Eight passed the check. The ninth gave the job's name in its own words, and the check said so.
- **Mastra Studio.** Two runs waited there for an answer, each with its score.

Not tested yet: a model set with `FOLLOW_UP_MODEL` and a key, because the nine drafts came through the Claude Code command line. Twenty's own cloud has not been tried either.

## Where things are

```
src/quotes/   the quiet rules, the draft check and the two sources, with no Mastra in them
src/mastra/   the agent, the tools, the workflow and the score
src/demo.ts   the demo in the terminal
data/         the sample: every firm, person and price in it is made up
test/         the tests
```

## Licence

[MIT](LICENSE)
