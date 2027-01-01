import { AsyncButton, Sheet } from '@tupa/controls';
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useState } from 'react';
import { useTranslations } from '../../core/i18n';
import { partAround, placed, type Part, type Point } from '../../core/photos/middle';

const percent = (part: number) => `${part * 100}%`;
/** The two shapes that a picture behind a page has: on a computer and on a phone. */
const windows = { wide: 1.7, tall: 0.5 };

/** Someone touches what matters in their photo, and sees at once what each screen shows of it. */
export function MiddleSheet({
  open,
  picture,
  onSave,
  onClose,
}: {
  open: boolean;
  picture: { url: string; width: number; height: number };
  onSave: (part: Part) => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useTranslations('photo');
  const all = useTranslations('common');
  const [point, setPoint] = useState<Point>({ x: 0.5, y: 0.5 });
  const part = partAround(point);
  const touch = (event: PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    const inside = (value: number) => Math.min(1, Math.max(0, value));
    setPoint({
      x: inside((event.clientX - box.left) / box.width),
      y: inside((event.clientY - box.top) / box.height),
    });
  };
  const steps: Record<string, [number, number]> = {
    ArrowLeft: [-0.05, 0],
    ArrowRight: [0.05, 0],
    ArrowUp: [0, -0.05],
    ArrowDown: [0, 0.05],
  };
  const step = (event: KeyboardEvent) => {
    const by = steps[event.key];
    if (!by) return;
    event.preventDefault();
    const { x, y } = part;
    const middle = { x: x + part.width / 2, y: y + part.height / 2 };
    setPoint({ x: middle.x + by[0], y: middle.y + by[1] });
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('middle')}
      footer={
        <AsyncButton
          variant="primary"
          busy={all('saving')}
          done={all('saved')}
          action={async () => {
            await onSave(part);
            onClose();
          }}
        >
          {all('save')}
        </AsyncButton>
      }
    >
      <div className="a-middle">
        <div
          className="a-middle-photo"
          role="group"
          aria-label={t('point')}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the arrow keys move the point
          tabIndex={0}
          style={{ '--ratio': picture.width / picture.height } as CSSProperties}
          onKeyDown={step}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            touch(event);
          }}
          onPointerMove={(event) =>
            event.currentTarget.hasPointerCapture(event.pointerId) && touch(event)
          }
        >
          <img src={picture.url} alt="" draggable={false} />
          <i
            style={{
              left: percent(part.x + part.width / 2),
              top: percent(part.y + part.height / 2),
            }}
          />
        </div>
        <div className="a-middle-windows">
          {(['wide', 'tall'] as const).map((shape) => {
            const place = placed(part, picture, windows[shape]);
            return (
              <figure key={shape} data-shape={shape}>
                <div style={{ aspectRatio: windows[shape] }}>
                  <img
                    src={picture.url}
                    alt=""
                    style={{
                      width: percent(place.width),
                      height: percent(place.height),
                      left: percent(place.left),
                      top: percent(place.top),
                    }}
                  />
                </div>
                <figcaption>{t(shape)}</figcaption>
              </figure>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}
