import { Icon, type IconName } from '@tupa/controls';
import type { StopKind } from '../core/model';

export const kindIcons: Record<StopKind, IconName> = {
  activity: 'pin',
  meal: 'bowl',
  stay: 'bed',
  flight: 'plane',
  train: 'train',
  transport: 'car',
};

export function KindIcon({ kind }: { kind: StopKind }) {
  return <Icon name={kindIcons[kind]} />;
}
