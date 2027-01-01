import { expect, it } from 'vite-plus/test';
import { addressOf } from './refs';
import { fileName, toMarkdown, toWords } from './send';

const zoneId = '01890000-0000-7000-8000-000000000001';
const id = '01890000-0000-7000-8000-000000000002';
const kyoto = `[Kyoto](${addressOf({ type: 'tupa.trip', zoneId, id })})`;
const today = () => 'Seven days in Kyoto';
const note = `${kyoto}\n\nWe go to ${kyoto} **soon**.\n\n- [x] Passport\n- [ ] Socks\n  - two pairs\n\n| Day | Costs |\n| --- | --- |\n| Monday | 12 |`;

it('sends words that people without Tupa can read', () => {
  expect(toWords('Packing', note, today)).toBe(
    [
      'Packing',
      'Seven days in Kyoto',
      'We go to Seven days in Kyoto soon.',
      '☑ Passport\n☐ Socks\n   • two pairs',
      'Day  |  Costs\nMonday  |  12',
    ].join('\n\n'),
  );
});

it('never gives away an address of a record', () => {
  for (const text of [toWords('', note, today), toMarkdown('', note, today)])
    expect(text).not.toMatch(/tupa:|0189/);
  expect(toMarkdown('Packing', note, () => undefined)).toMatch(
    /^# Packing\n\nKyoto\n\nWe go to Kyoto \*\*soon/,
  );
});

it('leaves out the line of a photo that goes along', () => {
  expect(toWords('', `One\n\n${kyoto.replace('Kyoto', '')}\n\nTwo`, () => '')).toBe('One\n\nTwo');
});

it('makes a name for a file', () => {
  expect(fileName('  A/B: "Trip"\n..')).toBe('A B Trip ..');
  expect(fileName('../..')).toBe('');
  expect(fileName('京都 / 打包')).toBe('京都 打包');
});
