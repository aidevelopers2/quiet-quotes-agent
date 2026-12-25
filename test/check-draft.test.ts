import { describe, expect, it } from 'vitest';
import { findProblems } from '../src/quotes/check-draft.ts';
import type { Quote } from '../src/quotes/quote.ts';
import { makeQuote } from './helpers.ts';

/** Checks one sentence in an email that is otherwise fine. The quote is for £12,400.00. */
const check = (sentence: string, changes: Partial<Quote> = {}): string[] => {
  const quote = makeQuote(changes);
  return findProblems({ quote, text: `Hi Marcus,\n\nI sent you our quote for the ${quote.job}. ${sentence}\n\nSam` });
};

describe('findProblems', () => {
  it('lets a plain follow-up through', () => {
    expect(check('Did it reach you? I am happy to change anything.')).toEqual([]);
  });

  it.each([
    'It came to £12,400.00.',
    'It came to £12,400.',
    'It came to £ 12400, as agreed.',
    'It came to GBP 12,400.00.',
    'It came to 12,400 pounds.',
    'It came to 12,400.',
  ])('accepts the quoted price: %s', (sentence) => {
    expect(check(sentence)).toEqual([]);
  });

  it.each([
    ['It came to £12,000.', '£12,000'],
    ['It came to £12.4k.', '£12.4k'],
    ['It came to £1,240.00.', '£1,240.00'],
    ['It came to $12,400.00.', '$12,400.00'],
    ['It came to 12,400 euros.', '12,400 euros'],
    ['It came to EUR 12,400.', 'EUR 12,400'],
    ['It came to 11,900 all in.', '11,900'],
  ])('catches any other price: %s', (sentence, mention) => {
    expect(check(sentence)).toEqual([`It says "${mention}", but the quote is £12,400.00.`]);
  });

  it('checks every price, not only the first', () => {
    expect(check('It came to £12,400.00, or £11,000 without the rail.')).toEqual([
      'It says "£11,000", but the quote is £12,400.00.',
    ]);
  });

  it('catches a price when the quote has none', () => {
    expect(check('It came to £900.', { amount: null })).toEqual(['It gives a price, "£900", but the quote has none.']);
  });

  it('knows prices in other currencies', () => {
    const amount = { micros: 1_234_500_000, currency: 'CAD' };
    expect(check('It came to CA$1,234.50.', { amount })).toEqual([]);
    expect(check('It came to $1,234.50.', { amount })).toEqual(['It says "$1,234.50", but the quote is CA$1,234.50.']);
    expect(check('It came to ¥120,000.', { amount: { micros: 120_000_000_000, currency: 'JPY' } })).toEqual([]);
  });

  it.each([
    ['I can offer a small discount.', 'discount'],
    ['I could take 10% off.', '10% off'],
    ['I could do 5 percent off.', '5 percent off'],
    ['We have a special offer on oak.', 'special offer'],
    ['I could knock a bit off.', 'knock a bit off'],
    ['I can reduce the price.', 'reduce the price'],
    ['We will fit it for free.', 'for free'],
    ['I will waive the delivery fee.', 'waive'],
    ['I could throw in the handrail.', 'throw in'],
  ])('catches an invented discount: %s', (sentence, words) => {
    expect(check(sentence)).toEqual([`It offers something that is not in the quote: "${words}".`]);
  });

  it.each([
    ['Please let me know by Friday.', 'by Friday'],
    ['Please answer before the end of the month.', 'before the end of'],
    ['The quote is valid until 3 May.', 'valid until'],
    ['The quote expires soon.', 'expires'],
    ['This is your last chance.', 'last chance'],
    ['Can you confirm within 5 days?', 'within 5 days'],
    ['I can hold the price until next week.', 'until next week'],
    ['Prices will rise after that.', 'Prices will rise'],
    ['If you confirm this week I can hold your place.', 'hold your place'],
  ])('catches an invented deadline: %s', (sentence, words) => {
    expect(check(sentence)).toEqual([`It sets a deadline that is not in the quote: "${words}".`]);
  });

  it.each(['[Your name]', '{{first_name}}', '<company>', 'TBC', 'XXX', '____'])(
    'catches a gap that was never filled in: %s',
    (gap) => {
      expect(check(`Regards from ${gap}`)).toEqual([`It still has a gap to fill in: "${gap}".`]);
    },
  );

  it.each([
    'Feel free to call me by phone, or reply by email.',
    'By the way, we have a free day next week if you want to visit the workshop.',
    'If you would like the drawings again, I can send them.',
    'Is now a good time, or is it better to talk later in the month?',
    'I know a new staircase is a big decision, so take your time.',
  ])('does not mistake ordinary words for an offer or a deadline: %s', (sentence) => {
    expect(check(sentence)).toEqual([]);
  });

  it('wants the right job, whatever the case and the line breaks', () => {
    const quote = makeQuote({ job: 'Oak staircase, east entrance' });
    expect(findProblems({ quote, text: 'Any news on the oak staircase,\neast entrance?' })).toEqual([]);
    expect(findProblems({ quote, text: 'Any news on the bakery counter?' })).toEqual([
      'It does not name the job, "Oak staircase, east entrance".',
    ]);
  });

  it('does not accept the job as part of a longer word', () => {
    expect(findProblems({ quote: makeQuote({ job: 'Bar' }), text: 'Any news on the barn doors?' })).toEqual([
      'It does not name the job, "Bar".',
    ]);
  });

  it('does not read numbers and offers in the names as promises', () => {
    expect(check('It came to £12,400.00.', { job: 'Cabinet for a 3,000 litre tank' })).toEqual([]);
    expect(check('Best to everyone at 50% Off Signs.', { job: 'Signs', customer: '50% Off Signs' })).toEqual([]);
    expect(check('Is it still needed?', { job: 'Sign (max. $5 per letter) [front]' })).toEqual([]);
  });

  it('allows 89 words and stops at 90', () => {
    const words = (count: number) => `Oak staircase${' word'.repeat(count - 2)}`;
    expect(findProblems({ quote: makeQuote(), text: words(89) })).toEqual([]);
    expect(findProblems({ quote: makeQuote(), text: words(90) })).toEqual(['It is 90 words long. Keep it under 90.']);
  });

  it('gives every reason at once', () => {
    expect(findProblems({ quote: makeQuote(), text: 'Hi [name], 10% off if you order by Friday!' })).toEqual([
      'It does not name the job, "Oak staircase".',
      'It offers something that is not in the quote: "10% off".',
      'It sets a deadline that is not in the quote: "by Friday".',
      'It still has a gap to fill in: "[name]".',
    ]);
  });
});
