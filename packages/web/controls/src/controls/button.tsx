import {
  type ComponentPropsWithRef,
  createElement,
  type ReactNode,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { colors, grow, materials } from '../engine/materials';
import { calm, clamp } from '../engine/motion';
import { draw, now, onFrame, pressOf, shapeOf, wake } from '../engine/stage';
import { useBrowserLayoutEffect, useGlass, useLatest, useSpring } from '../hooks';
import { Icon, type IconName } from '../icon';

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  /** `primary` is filled with ink. `ghost` shows its surface only while pressed. */
  variant?: 'default' | 'primary' | 'ghost';
  /** Makes it a link, for a button that leads to another page. */
  href?: string | undefined;
  target?: ComponentPropsWithRef<'a'>['target'];
  rel?: ComponentPropsWithRef<'a'>['rel'];
}

const kinds = { default: 'button', primary: 'primary', ghost: 'ghost' } as const;

export const Button = ({
  variant = 'default',
  className = '',
  type = 'button',
  href,
  children,
  ref,
  ...props
}: ButtonProps) => {
  const element = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => element.current!, []);
  const kind = kinds[variant];
  useGlass(element, kind);
  return createElement(
    href === undefined ? 'button' : 'a',
    {
      ref: element,
      ...(href === undefined ? { type } : { href, draggable: false }),
      ...props,
      className: `t-button ${variant === 'default' ? '' : `t-${variant}`} ${className}`,
      'data-glass': kind,
    },
    <span className="t-label">{children}</span>,
  );
};

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'aria-label'> {
  icon: IconName;
  /** Read by screen readers. */
  label: string;
}

export const IconButton = ({ icon, label, className = '', ...props }: IconButtonProps) => (
  <Button {...props} aria-label={label} className={`t-icon-only ${className}`}>
    <Icon name={icon} />
  </Button>
);

export interface AsyncButtonProps extends Omit<ButtonProps, 'onClick' | 'action' | 'href'> {
  /** The button confirms when this resolves and goes back to its label when it rejects. */
  action: () => Promise<unknown>;
  /** Receives what `action` rejected with. */
  onError?: (error: unknown) => void;
  busy: ReactNode;
  done: ReactNode;
  /** The page leaves afterwards, so the confirmation stays until it is gone. */
  stays?: boolean;
}

type Phase = 'idle' | 'busy' | 'done';
const DONE_MS = 1500;

/** A button that shows progress while `action` runs, then confirms. */
export const AsyncButton = ({
  action,
  onError,
  busy,
  done,
  stays = false,
  children,
  variant = 'default',
  className = '',
  type = 'button',
  ref,
  ...props
}: AsyncButtonProps) => {
  const button = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => button.current!, []);
  const [phase, setPhase] = useState<Phase>('idle');
  const [leaving, setLeaving] = useState<Phase | null>(null);
  const label = useRef<HTMLSpanElement>(null);
  const oldLabel = useRef<HTMLSpanElement>(null);
  const width = useRef<number | null>(null);
  const running = useRef(false);
  const phaseNow = useRef<Phase>('idle');
  const mounted = useRef(false);
  const kind = kinds[variant];
  useGlass(button, kind);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const go = (next: Phase) => {
    if (!mounted.current) return;
    width.current = button.current?.offsetWidth ?? null;
    setLeaving(phaseNow.current);
    phaseNow.current = next;
    setPhase(next);
    wake(600);
  };
  const run = async () => {
    if (running.current) return;
    running.current = true;
    go('busy');
    try {
      await action();
      go('done');
      if (stays) return;
      await new Promise((resolve) => setTimeout(resolve, DONE_MS));
    } catch (error) {
      onError?.(error);
    }
    go('idle');
    running.current = false;
  };

  // The old label fades out in place while the width eases to fit the new one.
  useBrowserLayoutEffect(() => {
    if (width.current === null || !button.current) return;
    button.current.animate(
      [{ width: `${width.current}px` }, { width: `${button.current.offsetWidth}px` }],
      { duration: calm() ? 1 : 460, easing: 'cubic-bezier(.3,1.35,.5,1)' },
    );
    label.current?.animate(
      [
        { opacity: 0, filter: 'blur(4px)', transform: 'scale(.9)' },
        { opacity: 1, filter: 'blur(0)', transform: 'none' },
      ],
      {
        duration: calm() ? 1 : 220,
        delay: calm() ? 0 : 60,
        fill: 'backwards',
        easing: 'ease-out',
      },
    );
    const fade = oldLabel.current?.animate(
      [{ opacity: 1 }, { opacity: 0, filter: 'blur(4px)', transform: 'scale(.9)' }],
      { duration: calm() ? 1 : 140, fill: 'forwards' },
    );
    if (fade) fade.onfinish = () => setLeaving(null);
  }, [phase]);

  const content: Record<Phase, ReactNode> = {
    idle: children,
    busy: (
      <>
        <i className="t-spinner" />
        {busy}
      </>
    ),
    done: (
      <>
        <Icon name="check" className="t-draw" />
        {done}
      </>
    ),
  };
  return (
    <button
      ref={button}
      type={type}
      {...props}
      className={`t-button ${variant === 'default' ? '' : `t-${variant}`} ${className}`}
      data-glass={kind}
      aria-busy={phase === 'busy' || undefined}
      onClick={() => void run()}
    >
      {leaving !== null && leaving !== phase && (
        <span ref={oldLabel} key={`old-${leaving}`} className="t-label-old" aria-hidden="true">
          {content[leaving]}
        </span>
      )}
      <span ref={label} key={phase} className="t-label">
        {content[phase]}
      </span>
    </button>
  );
};

export interface HoldButtonProps extends Omit<ButtonProps, 'variant' | 'onClick'> {
  /** Runs once the button has been held long enough. */
  onConfirm: () => void;
  /** `false` for a button at the end of a row that already starts with an icon. */
  icon?: IconName | false;
}

const HOLD_MS = 900;

/** A destructive action that needs a long press. Liquid fills the button while it is held. */
export const HoldButton = ({
  onConfirm,
  icon = 'trash',
  className = '',
  children,
  ref,
  ...props
}: HoldButtonProps) => {
  const element = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => element.current!, []);
  const words = useRef<HTMLSpanElement>(null);
  const fill = useSpring(0, 'morph');
  const confirm = useLatest(onConfirm);
  useGlass(element, 'button');
  useEffect(() => {
    const button = element.current!;
    const text = words.current!;
    const symbol = button.querySelector('svg');
    let timer = 0;
    let started = 0;
    const cancel = () => {
      clearTimeout(timer);
      timer = 0;
      fill.to(0, 'lead');
    };
    const begin = ({ timeStamp }: Event) => {
      if (timer || button.disabled) return;
      started = timeStamp;
      timer = window.setTimeout(() => {
        cancel();
        confirm.current();
      }, HOLD_MS + 20);
      wake();
    };
    const controller = new AbortController();
    const { signal } = controller;
    button.addEventListener('pointerdown', begin, { signal });
    // A busy page may hear of the release before its own timer. Whoever held long enough still did.
    const release = ({ timeStamp }: Event) => {
      const isHeld = timer && timeStamp - started >= HOLD_MS;
      cancel();
      if (isHeld) confirm.current();
    };
    for (const type of ['pointerup', 'keyup']) button.addEventListener(type, release, { signal });
    for (const type of ['pointerleave', 'pointercancel', 'blur'])
      button.addEventListener(type, cancel, { signal });
    button.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
    button.addEventListener(
      'keydown',
      (event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) begin(event);
      },
      { signal },
    );
    const stopFrame = onFrame(() => {
      if (!timer) return;
      fill.set(clamp((performance.now() - started) / HOLD_MS));
      wake();
    });
    const stopDraw = draw(button, () => {
      const shape = grow(shapeOf(button), pressOf(button).press.x * 3.5);
      const idle = fill.x < 0.005;
      const edge = idle ? -1000 : shape[0] + fill.x * (shape[2] + 10);
      // The label turns white exactly where the liquid has passed.
      text.style.setProperty('--f', `${edge - text.getBoundingClientRect().left}px`);
      if (symbol) {
        const box = symbol.getBoundingClientRect();
        symbol.style.color = edge > box.left + box.width / 2 ? '#fff' : '';
      }
      if (idle) return null;
      return {
        inset: 1,
        tint: materials.button().tint,
        s: [shape],
        lq: { x: edge, s: 5 * Math.sin(now() * 9), p: now() * 9, c: colors.dangerFill() },
      };
    });
    return () => {
      clearTimeout(timer);
      controller.abort();
      stopFrame();
      stopDraw();
    };
  }, [confirm, fill]);
  return (
    <button
      ref={element}
      type="button"
      {...props}
      className={`t-button t-hold ${className}`}
      data-glass="button"
    >
      <span className="t-label">
        {icon && <Icon name={icon} />}
        <span ref={words} className="t-hold-text">
          {children}
        </span>
      </span>
    </button>
  );
};
