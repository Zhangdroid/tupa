import { CropFrame, firstCrop, partOf, type Crop } from '@tupa/account/react';
import { Choices, FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { readPicture } from '@tupa/app-web/photo/readable';
import { drawView } from '@tupa/app-web/photo/view';
import { useRecords } from '@tupa/app-web/records';
import { Button, Chip, toast } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { setView } from '../core/actions';
import type { Photo } from '../core/model';

/** Width over height. The first one is that of the photo itself. */
const shapes = { own: 0, square: 1, wide: 3 / 2, tall: 2 / 3, film: 16 / 9 } as const;
type Shape = keyof typeof shapes;
type Turn = 0 | 1 | 2 | 3;
interface Turned {
  turn: Turn;
  src: string;
  width: number;
  height: number;
}
const all = { x: 0, y: 0, width: 1, height: 1 };

/** Turns a photo and chooses a part of it. The file stays, so all of it can come back. */
export function CutSheet({ photo, ...sheet }: OpenSheet & { photo: Photo }) {
  const t = useTranslations('cut');
  const common = useTranslations('common');
  const store = useRecords();
  const [turn, setTurn] = useState<Turn>(photo.view?.turn ?? 0);
  const [picture, setPicture] = useState<Turned | null>();
  /** Without one it is the part that was kept before. */
  const [shape, setShape] = useState<Shape | undefined>(photo.view ? undefined : 'own');
  const [crop, setCrop] = useState<Crop>();
  const { zoneId, assetId } = photo;
  useEffect(() => {
    let current = true;
    let src: string | undefined;
    void (async () => {
      const file = await store.file(zoneId, assetId);
      if (!file) throw Error('file_unavailable');
      const drawn = await drawView(await readPicture(file), { turn, ...all }, 1600);
      if (!current) return;
      src = URL.createObjectURL(drawn.file);
      setPicture({ turn, src, width: drawn.width, height: drawn.height });
    })().catch(() => current && setPicture(null));
    return () => {
      current = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [store, zoneId, assetId, turn]);
  const kept = shape ? undefined : photo.view;
  const ratio =
    kept?.ratio ?? (shapes[shape ?? 'own'] || (picture ? picture.width / picture.height : 1));
  const before = picture &&
    kept && {
      ...{ x: kept.x + kept.width / 2, y: kept.y + kept.height / 2 },
      zoom: partOf(picture, { x: 0, y: 0, zoom: 1 }, ratio).width / (kept.width * picture.width),
    };
  const part = crop ?? before ?? (picture ? firstCrop(picture, ratio) : undefined);
  const choose = (next: Shape) => {
    setShape(next);
    setCrop(undefined);
  };
  const keep = async (view: Photo['view']) => {
    const undo = await setView(store, photo, view);
    toast(common('saved'), { onUndo: () => void undo() });
  };
  const save = async () => {
    if (!picture || !part) return false;
    const { width: w, height: h } = partOf(picture, part, ratio);
    const [width, height] = [Math.min(1, w / picture.width), Math.min(1, h / picture.height)];
    const isAll = !turn && width > 0.999 && height > 0.999;
    const view = {
      ...{ turn, width, height, ratio: w / h },
      ...{ x: Math.max(0, part.x - width / 2), y: Math.max(0, part.y - height / 2) },
    };
    await keep(isAll ? undefined : view);
    return true;
  };
  return (
    <FormSheet {...sheet} title={t('title')} onSave={save}>
      {picture === null ? (
        <p>{t('away')}</p>
      ) : picture && part ? (
        <div className="ph-cut">
          <CropFrame
            key={`${picture.src} ${shape}`}
            {...{ picture, ratio }}
            crop={part}
            onCrop={setCrop}
            label={t('move')}
            zoom={t('zoom')}
          />
        </div>
      ) : (
        <div className="ph-cut" aria-busy="true" />
      )}
      <div className="ph-turn">
        <Button
          onClick={() => {
            setTurn(((turn + 1) % 4) as Turn);
            choose(shape ?? 'own');
          }}
        >
          {t('turn')}
        </Button>
        {photo.view && (
          <Button
            variant="ghost"
            onClick={() => {
              sheet.onClose();
              void keep(undefined);
            }}
          >
            {t('all')}
          </Button>
        )}
      </div>
      <Choices label={t('shape')}>
        {(Object.keys(shapes) as Shape[]).map((one) => (
          <Chip key={one} pressed={shape === one} onPressedChange={() => choose(one)}>
            {t(`shapes.${one}`)}
          </Chip>
        ))}
      </Choices>
    </FormSheet>
  );
}
