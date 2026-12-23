import { expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { brief, lean } from './brief';

it('says an input in fewer words, without losing a field or what it is for', () => {
  const place = z.strictObject({ name: z.string().max(100).describe('As a map knows it') });
  const input = z.strictObject({
    add: z.array(place).max(20).default([]),
    note: z.string().max(500).nullable().optional(),
    change: z.array(place.extend({ day: z.iso.date() })).describe('Only what differs'),
  });
  const { $schema: _, ...schema } = z.toJSONSchema(input, { io: 'input' });
  expect(brief(schema)).toEqual({
    type: 'object',
    required: ['change'],
    properties: {
      add: {
        type: 'array',
        default: [],
        items: {
          type: 'object',
          required: ['name'],
          properties: { name: { type: 'string', description: 'As a map knows it' } },
        },
      },
      note: { type: ['string', 'null'] },
      change: {
        type: 'array',
        description: 'Only what differs',
        items: {
          type: 'object',
          required: ['name', 'day'],
          properties: { name: { type: 'string' }, day: { type: 'string', format: 'date' } },
        },
      },
    },
  });
});

it('leaves out of an answer what says nothing', () => {
  expect(
    lean({ plans: [{ title: 'Zoo', notes: '', latitude: 32.7, seat: null }], ideas: [], count: 0 }),
  ).toEqual({ plans: [{ title: 'Zoo' }], count: 0 });
});
