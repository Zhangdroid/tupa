import type { StopKind } from '../core/model';

/** Drawn on the 24-pixel grid of the shared icons, with the same stroke. */
const paths: Record<StopKind, string> = {
  activity:
    'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.4a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8Z',
  meal: 'M7 3.5v5.2M10 3.5v5.2M4 3.5v5a3 3 0 0 0 6 0M7 11.5v9M17 20.5v-7M17 13.5c-2 0-3-1.8-3-4.6 0-3.2 1.4-5.4 3-5.4v10Z',
  stay: 'M3.5 19v-9.5M3.5 16h17v3M20.5 16v-2.5a3 3 0 0 0-3-3H10V16M6.8 13.2a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z',
  flight: 'm3.5 13.2 17-8.7-5.3 15-3.6-6.3-8.1 0ZM11.6 13.2l4-4',
  train:
    'M8 3.8h8a3 3 0 0 1 3 3v7.4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6.800a3 3 0 0 1 3-3ZM5 11h14M8.6 14.200h.01M15.4 14.200h.01M8.5 17.2 6.5 20.500M15.5 17.200l2 3.3',
  transport:
    'M4.5 15.800v-3.300l1.8-5a2.5 2.5 0 0 1 2.4-1.700h6.600a2.5 2.5 0 0 1 2.4 1.700l1.8 5v3.300M4.5 12.500h15M3.8 15.800h16.400v1.700H3.800zM7 17.500v1.700M17 17.500v1.7',
};

export function KindIcon({ kind }: { kind: StopKind }) {
  return (
    <svg className="t-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[kind]} />
    </svg>
  );
}
