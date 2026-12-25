import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { calm } from '../engine/motion';
import { afterPress } from '../engine/press';
import { wake } from '../engine/stage';
import { useBrowserLayoutEffect, useGlass, useLatest } from '../hooks';
import { Icon, type IconName } from '../icon';
import { FieldFrame, type FieldParts } from './field';
import { Popup } from './popup';

export interface Suggestion {
  id: string;
  title: string;
  /** A second line that tells two places with one name apart. */
  detail?: string;
  icon?: IconName;
}

interface SuggestParts extends FieldParts {
  /** What fits the text. The app does the searching, so it can ask a server or a list. */
  items: readonly Suggestion[];
  /** While the app is still searching. */
  busy?: boolean;
  /** A line under the list, such as the source of the data or that there is no connection. */
  note?: ReactNode;
  icon?: IconName;
  maxLength?: number;
  ref?: Ref<HTMLInputElement>;
}

/** The list under a field while it has the focus. */
const useSuggestions = ({
  items,
  note,
  onPick,
  prefersFirst,
  box,
}: Pick<SuggestParts, 'items' | 'note'> & {
  onPick: (item: Suggestion) => void;
  /** Enter takes the first item, unless another one is chosen. */
  prefersFirst: boolean;
  box: RefObject<HTMLElement | null>;
}) => {
  const id = useId();
  const [isWanted, setWanted] = useState(false);
  const [active, setActive] = useState(-1);
  const [seen, setSeen] = useState(items);
  if (seen !== items) {
    setSeen(items);
    // The same item stays chosen while more results arrive.
    const same = items.findIndex((item) => item.id === seen[active]?.id);
    setActive(same >= 0 ? same : prefersFirst && items.length ? 0 : -1);
  }
  const isOpen = isWanted && (items.length > 0 || Boolean(note));
  const pick = (item: Suggestion) => {
    setWanted(false);
    setActive(-1);
    onPick(item);
  };
  /** Returns whether the key belonged to the list. */
  const onKey = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return true;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && items.length) {
      event.preventDefault();
      setWanted(true);
      const next = active + step;
      const index = next < 0 ? items.length - 1 : next % items.length;
      setActive(index);
      document.getElementById(`${id}${index}`)?.scrollIntoView({ block: 'nearest' });
      return true;
    }
    const item = items[active];
    if (event.key !== 'Enter' || !isOpen || !item) return false;
    event.preventDefault();
    pick(item);
    return true;
  };
  return {
    isOpen,
    onKey,
    setWanted,
    input: {
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-expanded': isOpen,
      'aria-controls': `${id}list`,
      'aria-activedescendant': isOpen && items[active] ? `${id}${active}` : undefined,
      autoComplete: 'off',
      autoCorrect: 'off',
      spellCheck: false,
    } as const,
    list: (
      <Popup
        open={isOpen}
        onClose={() => setWanted(false)}
        anchor={box}
        maxHeight={320}
        // The field keeps the focus and the keyboard of the phone.
        onMouseDown={(event) => event.preventDefault()}
      >
        <div id={`${id}list`} role="listbox" className="t-options">
          {items.map((item, index) => (
            <div
              key={item.id}
              id={`${id}${index}`}
              role="option"
              className="t-option"
              aria-selected={index === active}
              onPointerMove={(event) => {
                if (event.pointerType === 'mouse' && index !== active) setActive(index);
              }}
              onClick={() => pick(item)}
            >
              {item.icon && <Icon name={item.icon} />}
              <span>
                <b>{item.title}</b>
                {item.detail && <small>{item.detail}</small>}
              </span>
            </div>
          ))}
        </div>
        {note && <p className="t-options-note">{note}</p>}
      </Popup>
    ),
  };
};

/** Three quiet dots while the app searches. They have their own place, so nothing moves. */
const Busy = ({ busy }: { busy: boolean }) => (
  <span className="t-field-busy" data-on={busy ? '' : undefined} aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
);

export interface SuggestFieldProps extends SuggestParts {
  value: string;
  onValueChange: (value: string) => void;
  onPick: (item: Suggestion) => void;
}

/** A text field that offers what fits. Any other text stays allowed. */
export const SuggestField = ({
  label,
  example,
  error,
  items,
  busy = false,
  note,
  icon,
  maxLength,
  ref,
  value,
  onValueChange,
  onPick,
}: SuggestFieldProps) => {
  const box = useRef<HTMLSpanElement>(null);
  const messageId = useId();
  useGlass(box, 'field');
  const suggest = useSuggestions({ items, note, onPick, prefersFirst: false, box });
  return (
    <div>
      <FieldFrame
        {...{ label, error, messageId, icon }}
        {...(example ? { example } : {})}
        boxRef={box}
        after={<Busy busy={busy} />}
      >
        <input
          {...suggest.input}
          ref={ref}
          type="text"
          placeholder=" "
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? messageId : undefined}
          value={value}
          onChange={(event) => {
            suggest.setWanted(true);
            onValueChange(event.target.value);
          }}
          onBlur={() => suggest.setWanted(false)}
          onKeyDown={(event) => void suggest.onKey(event)}
        />
      </FieldFrame>
      {suggest.list}
    </div>
  );
};

export interface SuggestListFieldProps extends SuggestParts {
  /** The items still answer what was typed before, so Enter waits for the right ones. */
  stale?: boolean;
  /** In order. The first one can have a meaning, such as naming the trip. */
  values: readonly Suggestion[];
  onValuesChange: (values: Suggestion[]) => void;
  query: string;
  onQueryChange: (query: string) => void;
  removeLabel: (title: string) => string;
}

/**
 * Several choices in one field, such as the places of a trip. Drag one to change the order, or hold
 * Alt and press an arrow key. Text that matches nothing is kept as it is.
 */
export const SuggestListField = ({
  label,
  example,
  error,
  items,
  busy = false,
  stale = false,
  note,
  icon,
  maxLength,
  ref,
  values,
  onValuesChange,
  query,
  onQueryChange,
  removeLabel,
}: SuggestListFieldProps) => {
  const box = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  const messageId = useId();
  useImperativeHandle(ref, () => input.current!, []);
  useGlass(box, 'field');

  const add = (item: Suggestion) => {
    onQueryChange('');
    const isKnown = values.some(
      ({ id, title }) => id === item.id || title.toLowerCase() === item.title.toLowerCase(),
    );
    if (!isKnown) onValuesChange([...values, item]);
  };
  const addText = () => {
    const title = query.trim();
    if (!title) return false;
    add(
      items.find((item) => item.title.toLowerCase() === title.toLowerCase()) ?? {
        id: `text:${title}`,
        title,
      },
    );
    return true;
  };
  const suggest = useSuggestions({ items, note, onPick: add, prefersFirst: true, box });

  // Enter before the results are there takes the first one as soon as it arrives.
  const [isWaiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!isWaiting || busy || stale) return;
    setWaiting(false);
    suggest.setWanted(false);
    if (items[0]) add(items[0]);
    else addText();
  });

  /** Where every token was, so that it can glide to its new place. */
  const places = useRef(new Map<string, { x: number; y: number }>());
  const drag = useRef<{ id: string; x: number; y: number; dx: number; dy: number; moved: boolean }>(
    null,
  );
  const boxHeight = useRef(0);
  const growth = useRef<Animation>(null);
  const tokens = () => [...(list.current?.querySelectorAll<HTMLElement>('.t-token') ?? [])];
  const follow = () => {
    const held = drag.current;
    const element = held && tokens().find((token) => token.dataset.id === held.id);
    if (!held?.moved || !element) return;
    element.style.translate = `${held.x - held.dx - element.offsetLeft}px ${held.y - held.dy - element.offsetTop}px`;
  };
  useBrowserLayoutEffect(() => {
    const before = places.current;
    places.current = new Map();
    for (const token of tokens()) {
      const id = token.dataset.id!;
      const at = { x: token.offsetLeft, y: token.offsetTop };
      const old = before.get(id);
      places.current.set(id, at);
      if (calm() || drag.current?.id === id) continue;
      if (!old) {
        if (before.size || values.length === 1)
          token.animate([{ opacity: 0, scale: 0.9 }, {}], { duration: 220, easing: 'ease-out' });
      } else if (old.x !== at.x || old.y !== at.y)
        token.animate(
          [{ translate: `${old.x - at.x}px ${old.y - at.y}px` }, { translate: '0 0' }],
          {
            duration: 300,
            easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
          },
        );
    }
    follow();
  }, [values]);
  useBrowserLayoutEffect(() => {
    // Another row makes the field taller, and what lies below it glides along.
    const running = growth.current?.playState === 'running' ? growth.current : null;
    const from = running ? box.current!.offsetHeight : boxHeight.current;
    const at = running?.currentTime ?? null;
    // Only without its own motion does the field tell how high it wants to be.
    running?.cancel();
    const height = box.current!.offsetHeight;
    if (running && height === boxHeight.current) {
      running.play();
      running.currentTime = at;
    } else if (!calm() && from && from !== height) {
      growth.current = box.current!.animate([{ height: `${from}px` }, { height: `${height}px` }], {
        duration: 300,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      });
      wake(320);
    }
    boxHeight.current = height;
  });

  const move = (from: number, to: number) => {
    const item = values[from];
    if (!item || to < 0 || to >= values.length || to === from) return;
    const next = values.filter((_, index) => index !== from);
    next.splice(to, 0, item);
    onValuesChange(next);
  };
  const remove = (index: number, focus?: number) => {
    onValuesChange(values.filter((_, at) => at !== index));
    const button = focus === undefined ? null : tokens()[focus]?.querySelector('button');
    (button ?? input.current)?.focus({ preventScroll: true });
  };
  const latest = useLatest({ values, move, addText });
  /**
   * Follows the pointer on the window. React puts a moved token back into the page, which would end
   * a pointer capture.
   */
  const grab = (event: PointerEvent<HTMLElement>, id: string) => {
    if (event.button || (event.target as Element).closest('button')) return;
    const token = event.currentTarget;
    const { pointerId } = event;
    const held = {
      id,
      x: event.clientX,
      y: event.clientY,
      dx: event.clientX - token.offsetLeft,
      dy: event.clientY - token.offsetTop,
      moved: false,
    };
    drag.current = held;
    const controller = new AbortController();
    const { signal } = controller;
    addEventListener(
      'pointermove',
      (next) => {
        if (next.pointerId !== pointerId) return;
        if (!held.moved && Math.hypot(next.clientX - held.x, next.clientY - held.y) < 5) return;
        held.moved = true;
        held.x = next.clientX;
        held.y = next.clientY;
        token.setAttribute('data-held', '');
        follow();
        const area = list.current!.getBoundingClientRect();
        const over = tokens().findIndex((other) => {
          // Its place in the layout, without the glide.
          const left = area.left + other.offsetLeft;
          const top = area.top + other.offsetTop;
          return (
            other !== token &&
            held.x > left + other.offsetWidth / 4 &&
            held.x < left + (other.offsetWidth * 3) / 4 &&
            held.y > top &&
            held.y < top + other.offsetHeight
          );
        });
        const from = latest.current.values.findIndex((value) => value.id === id);
        if (over >= 0 && from >= 0) latest.current.move(from, over);
      },
      { signal },
    );
    const release = (last: { pointerId: number }) => {
      if (last.pointerId !== pointerId) return;
      controller.abort();
      drag.current = null;
      token.removeAttribute('data-held');
      const from = token.style.translate;
      token.style.translate = '';
      if (from && !calm())
        token.animate([{ translate: from }, { translate: '0 0' }], {
          duration: 220,
          easing: 'ease-out',
        });
    };
    addEventListener('pointerup', release, { signal });
    addEventListener('pointercancel', release, { signal });
  };

  return (
    <div>
      <FieldFrame
        {...{ label, error, messageId, icon }}
        {...(example && !values.length ? { example } : {})}
        boxRef={box}
        multiline
        after={<Busy busy={busy} />}
      >
        <span
          ref={list}
          className="t-tokens"
          data-filled={values.length ? '' : undefined}
          // A press beside the tokens goes to the input through the label.
        >
          {values.map((item, index) => (
            <span
              key={item.id}
              className="t-token"
              data-id={item.id}
              onPointerDown={(event) => grab(event, item.id)}
              onClick={(event) => event.preventDefault()}
            >
              {item.title}
              <button
                type="button"
                aria-label={removeLabel(item.title)}
                onClick={() => remove(index)}
                onKeyDown={(event) => {
                  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                  if (step) {
                    event.preventDefault();
                    if (event.altKey) move(index, index + step);
                    else
                      (tokens()[index + step]?.querySelector('button') ?? input.current)?.focus();
                  }
                  if (event.key === 'Backspace' || event.key === 'Delete') {
                    event.preventDefault();
                    remove(index, Math.max(0, index - 1));
                  }
                }}
              >
                <Icon name="close" />
              </button>
            </span>
          ))}
          <input
            {...suggest.input}
            ref={input}
            type="text"
            placeholder=" "
            maxLength={maxLength}
            enterKeyHint="done"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? messageId : undefined}
            value={query}
            onChange={(event) => {
              suggest.setWanted(true);
              setWaiting(false);
              onQueryChange(event.target.value);
            }}
            onBlur={() => {
              suggest.setWanted(false);
              setWaiting(false);
              afterPress(() => latest.current.addText());
            }}
            onKeyDown={(event) => {
              if (stale && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                return setWaiting(true);
              }
              if (suggest.onKey(event)) return;
              if (['Enter', ',', '，', '、'].includes(event.key) && query.trim()) {
                event.preventDefault();
                if (busy && event.key === 'Enter') return setWaiting(true);
                suggest.setWanted(false);
                addText();
              }
              const isAtStart =
                !event.currentTarget.selectionStart && !event.currentTarget.selectionEnd;
              if (!isAtStart || !values.length) return;
              if (event.key === 'Backspace') remove(values.length - 1);
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                tokens().at(-1)?.querySelector('button')?.focus();
              }
            }}
          />
        </span>
      </FieldFrame>
      {suggest.list}
    </div>
  );
};
