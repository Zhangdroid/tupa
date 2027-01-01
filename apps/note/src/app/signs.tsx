import { Icon, type IconName } from '@tupa/controls';
import type { BlockKind } from './blocks';

/** What stands for a kind of line, wherever one is chosen. */
const signs: Record<BlockKind | 'line', string | { icon: IconName }> = {
  text: 'T',
  h1: 'H1',
  h2: 'H2',
  h3: 'H3',
  list: { icon: 'list' },
  numbers: '1.',
  boxes: { icon: 'tasks' },
  fold: { icon: 'right' },
  quote: '“',
  callout: { icon: 'idea' },
  code: '</>',
  line: { icon: 'minus' },
};

export function Sign({ kind }: { kind: BlockKind | 'line' }) {
  const sign = signs[kind];
  return typeof sign === 'string' ? (
    <i data-sign={kind} aria-hidden="true">
      {sign}
    </i>
  ) : (
    <Icon name={sign.icon} />
  );
}
