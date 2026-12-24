import { expect, it } from 'vite-plus/test';
import { droppedFiles } from './pick';

const file = (name: string) => ({
  name,
  isDirectory: false,
  file: (done: (file: File) => void) => done(new File(['x'], name)),
});
const folder = (name: string, ...inside: object[]) => ({
  name,
  isDirectory: true,
  createReader() {
    const pages = [inside, []];
    return { readEntries: (done: (page: object[]) => void) => done(pages.shift()!) };
  },
});
const drop = (...entries: object[]) =>
  droppedFiles({
    items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })),
  } as unknown as DataTransfer);

it('tells which folder a dropped file lay in', async () => {
  const picked = await drop(
    file('ticket.pdf'),
    folder('House', file('scan 1.pdf'), file('.DS_Store'), folder('Bills', file('scan 2.pdf'))),
  );
  expect(picked.map(({ name, folder }) => [name, folder])).toEqual([
    ['ticket.pdf', undefined],
    ['scan 1.pdf', 'House'],
    ['scan 2.pdf', 'Bills'],
  ]);
});
