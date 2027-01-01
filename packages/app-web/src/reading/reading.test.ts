/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { expect, it } from 'vite-plus/test';
import { facesFor, papers, readLook, sizes, usual } from './look';

it('keeps what it knows and puts the rest right', () => {
  expect(readLook({})).toEqual(usual);
  expect(readLook({ size: 99, face: 'comic', paper: 'cream', leading: 7 })).toEqual({
    ...{ ...usual, paper: 'cream' },
  });
  expect(readLook({ size: sizes.length }).size).toBe(sizes.length);
});

it('offers the brush script only for Chinese', () => {
  expect(facesFor('zh-Hans')).toContain('kai');
  expect(facesFor('ja')).not.toContain('kai');
  expect(facesFor('')).not.toContain('kai');
});

const luminance = (color: string) =>
  [1, 3, 5].reduce((sum, at, channel) => {
    const c = Number.parseInt(color.slice(at, at + 2), 16) / 255;
    const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][channel]!;
  }, 0);
it('can be read on every paper', () => {
  const css = readFileSync(new URL('reading.css', import.meta.url), 'utf8');
  for (const paper of papers.filter((one) => one !== 'auto')) {
    const rule = css.split(`[data-paper='${paper}'] {`)[1]!.split('}')[0]!;
    const color = (name: string) => luminance(new RegExp(`${name}: (#\\w+)`).exec(rule)![1]!);
    const contrast = (name: string) => {
      const [a, b] = [color(name), color('--t-page')];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    expect(contrast('--t-ink'), paper).toBeGreaterThan(8);
    expect(contrast('--t-muted'), paper).toBeGreaterThan(4.5);
  }
});
