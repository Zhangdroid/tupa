import { expect, it, vi } from 'vite-plus/test';
import { Answers } from './weather';

it('asks once for all days of a trip, and again after a failure', async () => {
  const answers = new Answers<string>(1000);
  const read = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue('sunny');
  expect(await answers.ask('kyoto', read)).toBe(false);
  // Every day of a trip asks at the same time. Together they once used up what a person may ask.
  expect(await Promise.all([1, 2, 3].map(() => answers.ask('kyoto', read)))).toEqual([
    true,
    true,
    true,
  ]);
  expect(read).toHaveBeenCalledTimes(2);
  expect(answers.get('kyoto')).toBe('sunny');
});
