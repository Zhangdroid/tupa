import { useMatch } from '@tanstack/react-router';
import { Dock } from '@tupa/controls';
import { dataMessages } from '../data/messages';
import { useLanguage } from '../preferences';
import { useUploads } from '.';
import { pickFiles } from './pick';

/** The plus on the page with everything. It is around all pages, so uploads go on on each. */
export const DataDock = () => {
  const { queue } = useUploads();
  const text = dataMessages(useLanguage());
  const isHere = useMatch({ from: '/data', shouldThrow: false });
  if (!queue || !isHere) return null;
  return (
    <Dock
      add={{
        title: text.add,
        items: [{ id: 'files', label: text.add, icon: 'plus' }],
        onSelect: () => pickFiles((files) => void queue.add(files)),
      }}
      labels={{ navigation: text.title, add: text.add, close: text.close, undo: text.undo }}
    />
  );
};
