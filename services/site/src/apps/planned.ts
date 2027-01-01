import type { App } from './plugin';

/**
 * Apps that we have said we will make. Only the website knows them. An app leaves this list by
 * itself as soon as it has a folder of the same name in `apps`.
 */
export const PLANNED: Pick<App, 'id' | 'name' | 'about'>[] = [
  {
    id: 'note',
    name: { en: 'Note', zh: 'Note' },
    about: {
      en: 'Notes that can hold anything you keep in Tupa.',
      zh: '笔记里能放下你存在 Tupa 的任何东西。',
    },
  },
  {
    id: 'photos',
    name: { en: 'Photos', zh: 'Photos' },
    about: { en: 'Your photos, on your own server.', zh: '你的照片，放在自己的服务器上。' },
  },
];
