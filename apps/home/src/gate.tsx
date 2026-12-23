import { Ground, usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useMemo } from 'react';

/**
 * The door of the house, for the pages where someone is let in. It opens from 0 (shut) to 1 as they
 * come nearer to being inside, and the light behind it goes on with it.
 */
export const Gate = ({ open }: { open: number }) => {
  const dark = usePrefersDark();
  const lamps = useMemo(() => [open ? 0.55 + open * 0.45 : 0], [open]);
  return (
    <div className="th-door">
      <Wall dark={dark} lamps={lamps} door={open} rim={72}>
        <div data-opening />
      </Wall>
      <Ground light="50%" />
    </div>
  );
};
