import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { makeFolder } from './helpers.ts';

const demo = resolve('src/demo.ts');

/** Runs the real demo in a new process each time, with the sample quotes in a folder of its own. */
const setUp = () => {
  const { folder, outbox } = makeFolder();
  mkdirSync(join(folder, 'data'));
  copyFileSync('data/sample-quotes.json', join(folder, 'data', 'sample-quotes.json'));
  const run = (typed: string, ...options: string[]) =>
    spawnSync(process.execPath, [demo, ...options], { cwd: folder, input: typed, encoding: 'utf8' });
  return { run, outbox };
};

it('answers every draft by itself, but never approves one that failed the check', () => {
  const { run, outbox } = setUp();
  const { stdout, status } = run('', '--answer', 'yes');
  expect(stdout).toContain('stand-in, a fixed text and no AI');
  expect(stdout).toContain(
    'Quiet for 7 days or more: 9\nWorth: £33,145.50, €9,650.00, $18,900.00, 1 without a price\n',
  );
  expect(stdout).toContain('7 saved to the outbox, 2 refused. No email was sent.');
  expect(readdirSync(outbox)).toHaveLength(7);
  expect(readdirSync(outbox).some((file) => /q-100[28]/.test(file))).toBe(false);
  expect(status).toBe(0);
}, 30_000);

it('keeps a draft waiting when it is closed, and picks it up in a new process', () => {
  const { run, outbox } = setUp();

  const first = run('');
  expect(first.stdout).toContain('Stopped. This draft is saved and waits for your answer.');
  expect(first.status).toBe(0);
  expect(existsSync(outbox)).toBe(false);

  const second = run('yes\nedit\nHello Marcus, any news on the oak staircase, east entrance?\n.\nno\n');
  expect(second.stdout).toContain('This draft was waiting from last time.');
  expect(second.stdout).toContain('2 saved to the outbox, 1 refused.');
  expect(readdirSync(outbox).sort()).toEqual(['q-1002-follow-up-3.txt', 'q-1004-follow-up-1.txt']);
  expect(readFileSync(join(outbox, 'q-1002-follow-up-3.txt'), 'utf8')).toContain(
    'any news on the oak staircase, east entrance?',
  );
}, 30_000);
