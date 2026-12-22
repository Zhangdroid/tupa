import { Icon, type IconName } from '@tupa/controls';
import type { StopKind } from '../core/model';

const icons: Record<StopKind, IconName> = {
  activity: 'pin',
  meal: 'bowl',
  stay: 'bed',
  flight: 'plane',
  train: 'train',
  transport: 'car',
};

export function KindIcon({ kind }: { kind: StopKind }) {
  return <Icon name={icons[kind]} />;
}
