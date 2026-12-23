import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCrash } from './read-crash.mjs';

const report = `trip (ios) stopped by itself
SIGSEGV

  libswiftCore.dylib+0xff
  Trip+0x1a2b3c

Version: 2.0.2 (24)
Build: 70b89f27-1634-3580-a695-57cdb41d7743`;
const symbols = { binary: 'Trip', builds: ['70B89F27-1634-3580-A695-57CDB41D7743'] };

void test('names only the places of the app', () => {
  const read = readCrash(report, symbols, (address) => `found ${address}`);
  assert.ok(read.includes('\n  libswiftCore.dylib+0xff\n  found 0x1001a2b3c\n'));
});

void test('refuses the names of another build', () => {
  assert.throws(() => readCrash(report, { ...symbols, builds: ['OTHER'] }, String), /OTHER/);
});
