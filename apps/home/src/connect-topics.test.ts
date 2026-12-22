import { connectionApproval } from '@tupa/schemas/connections';
import { expect, test } from 'vite-plus/test';
import { accessFor, type Topic, topics } from './connect-topics';

test('the server accepts every topic of the approval page, for reading only', () => {
  const access = accessFor(new Set(Object.keys(topics) as Topic[]));
  expect(connectionApproval.shape.access.parse(access)).toEqual(access);
  expect(access.every((entry) => 'mode' in entry && entry.mode === 'read')).toBe(true);
  expect(accessFor(new Set())).toEqual([]);
});
