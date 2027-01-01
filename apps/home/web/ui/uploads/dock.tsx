import { useMatch } from '@tanstack/react-router';
import { Dock } from '@tupa/controls';
import { useDataMessages } from '../../core/data/messages';
import { useUploads } from '@tupa/app-web/uploads';
import { pickFiles } from '@tupa/app-web/uploads/pick';

/** The plus on the page with everything. It is around all pages, so uploads go on on each. */
export const DataDock = () => {
  const { queue } = useUploads();
  const text = useDataMessages();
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
