import { AsyncButton, Button, Sheet, Slider } from '@tupa/controls';
import {
  type ComponentProps,
  type CSSProperties,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { explain, useAccountContext } from './context';
import { type Crop, firstCrop, inside, maxZoom, move, partOf, type Size } from './crop';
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

/** Moves a new photo into the frame, then saves it. */
export const CropPhoto = ({
  picture,
  ratio,
  onSave,
  onAnother,
  onDone,
}: {
  picture: HTMLImageElement;
  /** Width over height, for a frame with corners. Without it a round face is cut out. */
  ratio?: number | undefined;
  /** Keeps the part that was cut out. */
  onSave: (photo: Blob) => Promise<unknown>;
  onAnother: () => void;
  onDone: () => void;
}) => {
  const text = accountMessages(useAccountContext().language);
  const [crop, setCrop] = useState<Crop>(() => firstCrop(sizeOf(picture), ratio));
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="ta-task">
      <CropFrame
        picture={{ src: picture.src, ...sizeOf(picture) }}
        {...{ crop, ratio }}
        onCrop={setCrop}
        label={text.movePhoto}
        zoom={text.zoom}
      />
      <AsyncButton
        variant="primary"
        action={async () => {
          setProblem(null);
          await onSave(await cut(picture, crop, ratio));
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
  /** Width over height, for anything but a face. */
  ratio?: number;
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

/**
 * The picture under a window, and how large it is. The window is round for a face, and has corners
 * when there is a `ratio`.
 */
export const CropFrame = ({
  zoom,
  ...props
}: ComponentProps<typeof Frame> & {
  /** The name of the slider. */
  zoom: string;
}) => {
  const { picture, crop, ratio, onCrop } = props;
  return (
    <>
      <Frame {...props} />
      <Slider
        aria-label={zoom}
        min={0}
        max={100}
        value={(Math.log(crop.zoom) / Math.log(maxZoom)) * 100}
        onValueChange={(value) =>
          onCrop(inside({ ...crop, zoom: maxZoom ** (value / 100) }, picture, ratio))
        }
      />
    </>
  );
};

/** The picture under a window. Drag it, pinch it, turn the wheel or use the arrow keys. */
const Frame = ({
  picture,
  crop,
  ratio,
  onCrop,
  label,
}: {
  picture: Size & { src: string };
  crop: Crop;
  ratio?: number | undefined;
  onCrop: (crop: Crop) => void;
  label: string;
}) => {
  const size = picture;
  const part = partOf(size, crop, ratio);
  const frame = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const latest = useRef({ crop, onCrop, size, ratio });
  useEffect(() => {
    latest.current = { crop, onCrop, size, ratio };
  });
  useEffect(() => {
    const element = frame.current!;
    // React listens to the wheel passively, and the sheet would scroll as well.
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const { crop, onCrop, size, ratio } = latest.current;
      onCrop(inside({ ...crop, zoom: crop.zoom * Math.exp(-event.deltaY / 300) }, size, ratio));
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
    const { clientWidth, clientHeight } = frame.current!;
    const zoom = distance ? crop.zoom * (apart() / distance) : crop.zoom;
    onCrop(
      move(
        inside({ ...crop, zoom }, size, ratio),
        size,
        (event.clientX - before.x) / (clientWidth * down.size),
        (event.clientY - before.y) / (clientHeight * down.size),
        ratio,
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
      data-flat={ratio ? '' : undefined}
      style={{ '--ratio': ratio } as CSSProperties}
      role="group"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the arrow keys move the picture
      tabIndex={0}
      onKeyDown={(event) => {
        const by = step[event.key];
        if (!by) return;
        event.preventDefault();
        onCrop(move(crop, size, ...by, ratio));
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
          width: percent(size.width / part.width),
          height: percent(size.height / part.height),
          left: percent(0.5 - (crop.x * size.width) / part.width),
          top: percent(0.5 - (crop.y * size.height) / part.height),
        }}
      />
    </div>
  );
};

const cut = async (picture: HTMLImageElement, crop: Crop, ratio = 1) => {
  const canvas = document.createElement('canvas');
  const size = sizeOf(picture);
  const part = partOf(size, crop, ratio);
  // A cover is looked at in the size of a page, a face never is.
  const wide = ratio === 1 ? pixels : Math.min(800, Math.round(part.width));
  const [width, height] = [wide, Math.round(wide / ratio)];
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d')!;
  // JPEG has no transparency and would show black.
  context.fillStyle = '#fff'; // design: the paper under a transparent picture
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  const [left, top] = [crop.x * size.width, crop.y * size.height];
  context.drawImage(
    ...([picture, left - part.width / 2, top - part.height / 2, part.width, part.height] as const),
    ...([0, 0, width, height] as const),
  );
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86));
  if (!blob) throw Error('photo_not_made');
  return blob;
};
