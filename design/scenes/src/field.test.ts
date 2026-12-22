import { expect, it } from 'vite-plus/test';
import { COLUMNS, Field } from './field';

const run = (field: Field, seconds: number, each?: (at: number) => void) => {
  for (let at = 0; at < seconds; at += 1 / 60) {
    each?.(at);
    field.step(1 / 60, 800, 560, 60);
  }
};
const largest = (field: Field) => field.shift.reduce((most, x) => Math.max(most, Math.abs(x)), 0);

it('moves cells aside near the pointer only, and lets them return', () => {
  const field = new Field();
  field.move(400, 280);
  run(field, 1);
  const cell = (column: number, row: number) => field.shift[(row * COLUMNS + column) * 2]!;
  expect(cell(43, 28)).toBeGreaterThan(1);
  expect(cell(36, 28)).toBeLessThan(-1);
  expect(cell(5, 5)).toBe(0);
  field.leave();
  run(field, 3);
  expect(field.busy).toBe(false);
  expect(largest(field)).toBe(0);
});

it('stays gentle while the pointer circles fast, also with late frames', () => {
  const field = new Field();
  run(field, 4, (at) => field.move(400 + 90 * Math.cos(at * 14), 280 + 90 * Math.sin(at * 14)));
  expect(largest(field)).toBeLessThan(45);
  for (let i = 0; i < 40; i++) field.step(0.1, 800, 560, 60);
  expect(largest(field)).toBeLessThan(45);
});
