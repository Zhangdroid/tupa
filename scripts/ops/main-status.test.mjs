import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baseOf, cutOff, describe, judge } from './main-status.mjs';

void test('A stopped run neither breaks main nor mends it', () => {
  const [stopped, broken, sound] = ['cancelled', 'failure', 'success'].map((conclusion) => ({
    conclusion,
  }));
  assert.deepEqual(judge([stopped, broken, stopped, sound]), { newest: broken, sound });
  assert.deepEqual(judge([stopped, sound, broken]), { newest: sound, sound });
  assert.deepEqual(judge([stopped]), { newest: undefined, sound: undefined });
});

void test('A stopped run is told as long as no newer one has ended', () => {
  const [stopped, sound] = ['cancelled', 'success'].map((conclusion) => ({ conclusion }));
  assert.equal(cutOff([stopped, sound]), stopped);
  assert.equal(cutOff([sound, stopped]), undefined);
  assert.equal(cutOff([]), undefined);
});

void test('A push is compared with the last commit that passed', () => {
  const run = (head_sha, conclusion, event = 'push') => ({ head_sha, conclusion, event });
  const sound = run('good', 'success');
  assert.equal(baseOf([sound, run('old', 'success')]), 'good');
  // What failed in between is checked again.
  assert.equal(baseOf([run('b', 'failure'), run('a', 'cancelled'), sound]), 'good');
  // The run of everything at night knows more than those of single changes.
  assert.equal(baseOf([run('b', 'failure', 'schedule'), sound]), undefined);
  assert.equal(baseOf([run('c', 'success'), run('b', 'failure', 'schedule'), sound]), 'c');
  assert.equal(baseOf([run('b', 'failure')]), undefined);
});

void test('The first push after a night runs everything', () => {
  const sound = { head_sha: 'good', conclusion: 'success', event: 'push' };
  const base = (created_at, now) => baseOf([{ ...sound, created_at }], new Date(now));
  assert.equal(base('2026-12-23T12:00:00Z', '2026-12-24T11:00:00Z'), 'good');
  assert.equal(base('2026-12-23T12:00:00Z', '2026-12-24T11:30:00Z'), undefined);
  assert.equal(base('2026-12-24T11:20:00Z', '2026-12-24T11:30:00Z'), 'good');
  assert.equal(base('2026-12-24T01:00:00Z', '2026-12-24T02:00:00Z'), 'good');
});

void test('A commit names the session that wrote it', () => {
  const commit = (message) => ({ sha: '0123456789', commit: { message, author: { name: 'Ada' } } });
  assert.equal(describe(commit('fix: a door\n\nIt was stuck.')), '01234567 Ada: fix: a door');
  assert.match(
    describe(commit('fix: a door\n\nClaude-Session: https://claude.ai/code/session_1')),
    /door\n +https:\/\/claude\.ai\/code\/session_1$/,
  );
});
