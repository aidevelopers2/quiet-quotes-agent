import type { Email } from './email.ts';
import { formatMoney, type Money } from './quote.ts';

const MAX_WORDS = 90;

const CODE = '(?:GBP|USD|EUR|CHF|CAD|AUD|NZD)';

const MONEY = new RegExp(
  [
    // £4,850, CA$4,850, GBP 4850, £4.8k
    `(?:(?:\\b[A-Z]{1,3})?[£$€¥]|\\b${CODE})\\s?\\d[\\d,.]*(?:\\s?(?:k|m|thousand|million)\\b)?`,
    // 4,850 €, 4850 pounds
    `\\b\\d[\\d,.]*\\s?(?:[£$€](?!\\s?\\d)|(?:${CODE}|pounds?|dollars?|euros?)\\b)`,
    // 4,850
    `\\b\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?`,
  ].join('|'),
  'gi',
);

const DISCOUNT = new RegExp(
  [
    `\\bdiscount\\w*|\\bwaive\\w*`,
    `\\b\\d+(?:\\.\\d+)?\\s?(?:%|per\\s?cent\\b)(?: off\\b)?`,
    `\\b(?:special|reduced|lower|better) (?:offer|price|rate|deal)`,
    `\\b(?:reduce|lower|drop|cut|beat|match) (?:(?:the|our|my|your|that|this) )?(?:price|quote|cost)`,
    `\\bknock\\b[^.!?\\n]{0,25}\\boff\\b|\\boff the (?:price|quote|total|cost)\\b|\\bmoney off\\b|\\bhalf price\\b`,
    `\\bfor free\\b|\\bfree of charge\\b|\\bno (?:extra )?(?:cost|charge)\\b|\\bthrow in\\b`,
  ].join('|'),
  'i',
);

const WHEN = [
  `(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tonight|tomorrow|noon|midnight|christmas|new year`,
  `(?:the )?end of|(?:this|next) (?:week|month|year)|\\d{1,2}(?:st|nd|rd|th)?\\b`,
  `(?:january|february|march|april|may|june|july|august|september|october|november|december)\\b`,
].join('|');

const DEADLINE = new RegExp(
  [
    `\\b(?:by|before|until|till) (?:${WHEN})`,
    `\\bdeadline\\b|\\bexpir\\w+|\\bvalid (?:until|till|for)\\b|\\blimited time\\b|\\b(?:today|this week) only\\b`,
    `\\b(?:last|final) (?:chance|notice|reminder|offer)\\b|\\bhold your (?:place|slot|spot)\\b`,
    `\\bonly \\d+ (?:days?|hours?|places?|slots?|spots?)\\b|\\bwithin \\d+ (?:days?|hours?)\\b`,
    `\\bprices? (?:will )?(?:go(?:es)? up|rises?|increases?)\\b`,
  ].join('|'),
  'i',
);

const PLACEHOLDER =
  /\[[^\]\n]*\]|\{\{?[^}\n]*\}\}?|<[a-z][^>\n]*>|\b(?:tbc|tbd|todo|xxx+|lorem ipsum|your name)\b|_{3,}/i;

const CURRENCY_WORDS: Record<string, string[]> = {
  GBP: ['pound', 'pounds'],
  USD: ['dollar', 'dollars'],
  EUR: ['euro', 'euros'],
};

const oneSpace = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Finds any of these names, but not as part of a longer word. */
const anyOf = (...names: string[]): RegExp => {
  const patterns = names.filter(Boolean).map((name) => oneSpace(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
};

/** True only for the quoted price itself: £4,850.00, £4850, 4,850 pounds. */
const isQuotedPrice = (mention: string, amount: Money): boolean => {
  const [, symbol = '', price = ''] = /^(\D*)(.*)$/.exec(formatMoney(amount)) ?? [];
  const numbers = [price, price.replace(/\.00$/, '')].flatMap((number) => [number, number.replaceAll(',', '')]);
  const units = ['', symbol.trim(), amount.currency, ...(CURRENCY_WORDS[amount.currency] ?? [])];
  const number = mention.replace(/[^\d,.]/g, '');
  const unit = mention.replace(/[\d,.\s]/g, '');
  return numbers.includes(number) && units.some((known) => known.toLowerCase() === unit.toLowerCase());
};

/** What is wrong with a draft, in words a person can act on. An empty list means nothing was found. */
export const findProblems = ({ quote, text: draft }: Email): string[] => {
  const problems: string[] = [];
  const text = oneSpace(draft);
  // Names are taken out first, so a job like "3,000 litre tank" is not read as a price or a promise.
  const claims = text.replace(anyOf(quote.job, quote.customer), '…');

  const words = text.split(' ').length;
  if (words >= MAX_WORDS) problems.push(`It is ${words} words long. Keep it under ${MAX_WORDS}.`);

  if (!anyOf(quote.job).test(text)) problems.push(`It does not name the job, "${quote.job}".`);

  for (const [match] of claims.matchAll(MONEY)) {
    const mention = match.replace(/[\s,.]+$/, '');
    if (!quote.amount) problems.push(`It gives a price, "${mention}", but the quote has none.`);
    else if (!isQuotedPrice(mention, quote.amount)) {
      problems.push(`It says "${mention}", but the quote is ${formatMoney(quote.amount)}.`);
    }
  }

  const discount = DISCOUNT.exec(claims);
  if (discount) problems.push(`It offers something that is not in the quote: "${discount[0]}".`);

  const deadline = DEADLINE.exec(claims);
  if (deadline) problems.push(`It sets a deadline that is not in the quote: "${deadline[0]}".`);

  const placeholder = PLACEHOLDER.exec(claims);
  if (placeholder) problems.push(`It still has a gap to fill in: "${placeholder[0]}".`);

  return problems;
};
