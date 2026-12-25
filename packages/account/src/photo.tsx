import { AsyncButton, Button, Sheet, Slider } from '@tupa/controls';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { explain, useAccountContext } from './context';
import { type Crop, firstCrop, inside, maxZoom, move, sideOf } from './crop';
import { accountMessages } from './messages';

/** Sharp at the largest size on any screen, and about 40 KB. */
const pixels = 384;

/** Opens a picture from this device. `pick` shows the choice of files. */
export const usePicture = () => {
  const text = accountMessages(useAccountContext().language);
  const [picture, setPicture] = useState<HTMLImageElement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      if (picture) URL.revokeObjectURL(picture.src);
    },
    [picture],
  );
  const read = async (chosen: File | undefined) => {
    if (!chosen) return;
    setProblem(null);
    const next = new Image();
    next.src = URL.createObjectURL(chosen);
    try {
      await next.decode();
      setPicture(next);
    } catch {
      URL.revokeObjectURL(next.src);
      setProblem(text.unreadablePhoto);
    }
  };
  return {
    picture,
    problem,
    pick: () => file.current?.click(),
    close: () => setPicture(null),
    input: (
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        aria-label={text.choosePhoto}
        onChange={(event) => {
          void read(event.target.files?.[0]);
          // The same file can be chosen again.
          event.target.value = '';
        }}
      />
    ),
  };
};

/** Moves a new photo into the circle, then saves it. */
export const CropPhoto = ({
  picture,
  onSave,
  onAnother,
  onDone,
}: {
  picture: HTMLImageElement;
  /** Keeps the square that was cut out. */
  onSave: (photo: Blob) => Promise<unknown>;
  onAnother: () => void;
  onDone: () => void;
}) => {
  const text = accountMessages(useAccountContext().language);
  const [crop, setCrop] = useState<Crop>(() => firstCrop(sizeOf(picture)));
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="ta-task">
      <Frame picture={picture} crop={crop} onCrop={setCrop} label={text.movePhoto} />
      <Slider
        aria-label={text.zoom}
        min={0}
        max={100}
        value={(Math.log(crop.zoom) / Math.log(maxZoom)) * 100}
        onValueChange={(value) =>
          setCrop(inside({ ...crop, zoom: maxZoom ** (value / 100) }, sizeOf(picture)))
        }
      />
      <AsyncButton
        variant="primary"
        action={async () => {
          setProblem(null);
          await onSave(await cut(picture, crop));
          setTimeout(onDone, 900);
        }}
        onError={(error) => setProblem(explain(error, text))}
        busy={text.saving}
        done={text.savedName}
      >
        {text.save}
      </AsyncButton>
      <Button variant="ghost" onClick={onAnother}>
        {text.anotherPhoto}
      </Button>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </div>
  );
};

/** The same on a sheet of its own, for the photo of anyone. It is open while there is a `photo`. */
export const CropSheet = ({
  title,
  photo,
  onClose,
  ...props
}: {
  title: string;
  photo: Blob | undefined;
  onSave: (photo: Blob) => Promise<unknown>;
  onAnother: () => void;
  onClose: () => void;
}) => {
  const [picture, setPicture] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    // While the sheet closes, the last picture stays on it.
    if (!photo) return;
    const next = new Image();
    let current = true;
    next.src = URL.createObjectURL(photo);
    next.decode().then(
      () => current && setPicture(next),
      () => current && onClose(),
    );
    return () => {
      current = false;
      URL.revokeObjectURL(next.src);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another photo is read again
  }, [photo]);
  return (
    <Sheet
      open={Boolean(photo && picture)}
      onOpenChange={(open) => !open && onClose()}
      title={title}
    >
      {picture && <CropPhoto key={picture.src} picture={picture} onDone={onClose} {...props} />}
    </Sheet>
  );
};

const sizeOf = ({ naturalWidth, naturalHeight }: HTMLImageElement) => ({
  width: naturalWidth,
  height: naturalHeight,
});
const percent = (part: number) => `${part * 100}%`;

/** The picture under a round window. Drag it, pinch it, turn the wheel or use the arrow keys. */
const Frame = ({
  picture,
  crop,
  onCrop,
  label,
}: {
  picture: HTMLImageElement;
  crop: Crop;
  onCrop: (crop: Crop) => void;
  label: string;
}) => {
  const size = sizeOf(picture);
  const side = sideOf(size, crop);
  const frame = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const latest = useRef({ crop, onCrop, size });
  useEffect(() => {
    latest.current = { crop, onCrop, size };
  });
  useEffect(() => {
    const element = frame.current!;
    // React listens to the wheel passively, and the sheet would scroll as well.
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const { crop, onCrop, size } = latest.current;
      onCrop(inside({ ...crop, zoom: crop.zoom * Math.exp(-event.deltaY / 300) }, size));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const drag = (event: PointerEvent) => {
    const down = fingers.current;
    const before = down.get(event.pointerId);
    if (!before) return;
    const apart = () => {
      const [a, b] = [...down.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const distance = apart();
    down.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const width = frame.current!.clientWidth * down.size;
    const zoom = distance ? crop.zoom * (apart() / distance) : crop.zoom;
    onCrop(
      move(
        inside({ ...crop, zoom }, size),
        size,
        (event.clientX - before.x) / width,
        (event.clientY - before.y) / width,
      ),
    );
  };
  const lift = (event: PointerEvent) => void fingers.current.delete(event.pointerId);
  const step: Record<string, [number, number]> = {
    ArrowLeft: [0.05, 0],
    ArrowRight: [-0.05, 0],
    ArrowUp: [0, 0.05],
    ArrowDown: [0, -0.05],
  };
  return (
    <div
      ref={frame}
      className="ta-crop"
      role="group"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the arrow keys move the picture
      tabIndex={0}
      onKeyDown={(event) => {
        const by = step[event.key];
        if (!by) return;
        event.preventDefault();
        onCrop(move(crop, size, ...by));
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }}
      onPointerMove={drag}
      onPointerUp={lift}
      onPointerCancel={lift}
    >
      <img
        src={picture.src}
        alt=""
        draggable={false}
        style={{
          width: percent(size.width / side),
          height: percent(size.height / side),
          left: percent(0.5 - (crop.x * size.width) / side),
          top: percent(0.5 - (crop.y * size.height) / side),
        }}
      />
    </div>
  );
};

const cut = async (picture: HTMLImageElement, crop: Crop) => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = pixels;
  const context = canvas.getContext('2d')!;
  const size = sizeOf(picture);
  const side = sideOf(size, crop);
  // JPEG has no transparency and would show black.
  context.fillStyle = '#fff'; // design: the paper under a transparent picture
  context.fillRect(0, 0, pixels, pixels);
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    picture,
    crop.x * size.width - side / 2,
    crop.y * size.height - side / 2,
    side,
    side,
    0,
    0,
    pixels,
    pixels,
  );
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86));
  if (!blob) throw Error('photo_not_made');
  return blob;
};
