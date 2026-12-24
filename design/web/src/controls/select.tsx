import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useControlled, useGlass } from '../hooks';
import { Icon, type IconName } from '../icon';
import { ButtonField } from './field';
import { Popup } from './popup';

export interface SelectItem<T extends string> {
  value: T;
  label: string;
  /** A second line, such as the weekday of a day. */
  detail?: string;
  icon?: IconName;
  /** Stands at the end of the line, such as how many there are. */
  count?: string;
}

export interface SelectFieldProps<T extends string> {
  label: ReactNode;
  items: readonly SelectItem<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  error?: string | null | undefined;
  icon?: IconName;
}

/** The list that a field or a chip opens. */
const Options = <T extends string>({
  label,
  items,
  value,
  onChoose,
  onLeave,
  anchor,
  isOpen,
  onClose,
  maxHeight = 340,
  minWidth = 220,
}: {
  label: string | undefined;
  items: readonly SelectItem<T>[];
  value: T | undefined;
  onChoose: (value: T) => void;
  onLeave: () => void;
  anchor: RefObject<HTMLElement | null>;
  isOpen: boolean;
  onClose: () => void;
  maxHeight?: number;
  minWidth?: number;
}) => {
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', time: 0 });
  const id = useId();

  useEffect(() => {
    if (!isOpen) return;
    // Without a choice nothing looks chosen. The arrow keys start from the first line then.
    const option = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    (option ?? list.current)?.focus({ preventScroll: true });
    const popup = option?.closest('.t-popup');
    if (option && popup) popup.scrollTop = option.offsetTop - 120;
  }, [isOpen]);

  const onKeyDown = (event: KeyboardEvent) => {
    const options = [...(list.current?.querySelectorAll('button') ?? [])];
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    const steps: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: options.length - 1,
    };
    const next = steps[event.key];
    if (next !== undefined) {
      event.preventDefault();
      options[next]?.focus();
    } else if (event.key === 'Tab') onLeave();
    else if (event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey) {
      // Typing the start of a label goes to it.
      const { text, time } = typed.current;
      const search = (event.timeStamp - time < 700 ? text : '') + event.key.toLowerCase();
      typed.current = { text: search, time: event.timeStamp };
      const found = items.findIndex((item) => item.label.toLowerCase().startsWith(search));
      options[found]?.focus();
    }
  };
  return (
    <Popup
      open={isOpen}
      onClose={onClose}
      anchor={anchor}
      minWidth={minWidth}
      maxHeight={maxHeight}
      enough={240}
    >
      <div
        ref={list}
        role="listbox"
        tabIndex={-1}
        id={id}
        aria-label={label}
        className="t-options"
        onKeyDown={onKeyDown}
      >
        {items.map((item) => (
          <button
            key={item.value}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={item.value === value}
            className="t-option"
            onClick={() => {
              onChoose(item.value);
              onClose();
            }}
          >
            {item.icon && <Icon name={item.icon} />}
            <span>
              <b>{item.label}</b>
              {item.detail && <small>{item.detail}</small>}
            </span>
            {item.count && <small className="t-option-count">{item.count}</small>}
            <Icon name="check" className="t-option-check" />
          </button>
        ))}
      </div>
    </Popup>
  );
};

/** One choice from a list, as a field of a form. On a page, use the Menu. */
export const SelectField = <T extends string>({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  error,
  icon,
}: SelectFieldProps<T>) => {
  const [selected, setSelected] = useControlled<T | undefined>(value, defaultValue, (next) => {
    if (next !== undefined) onValueChange?.(next);
  });
  const [isOpen, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const current = items.find((item) => item.value === selected);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  return (
    <div ref={root}>
      <ButtonField
        {...{ label, error, isOpen, icon }}
        text={current?.label ?? ''}
        popup="listbox"
        buttonRef={button}
        onPress={() => setOpen(!isOpen)}
        after={<Icon name="down" className="t-field-chevron" />}
      />
      <Options
        label={typeof label === 'string' ? label : undefined}
        items={items}
        value={selected}
        onChoose={setSelected}
        onLeave={() => setOpen(false)}
        anchor={button}
        isOpen={isOpen}
        onClose={close}
      />
    </div>
  );
};

export interface ChipSelectProps<T extends string> {
  /** What the choice is about. The chip shows it while nothing is chosen. */
  label: string;
  items: readonly SelectItem<T>[];
  /** What is chosen. Without one of the items the chip is not pressed. */
  value: T | undefined;
  onValueChange: (value: T) => void;
  /** The item that leaves everything as it is, so that the chip is not pressed either. */
  none?: T;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** A chip that opens a list: the choices that have no chip of their own, or a second, quieter one. */
export const ChipSelect = <T extends string>({
  label,
  items,
  value,
  onValueChange,
  none,
  open,
  onOpenChange,
}: ChipSelectProps<T>) => {
  const [isOpen, setOpen] = useControlled(open, false, onOpenChange);
  const button = useRef<HTMLButtonElement>(null);
  const current = value === none ? undefined : items.find((item) => item.value === value);
  useGlass(button, current ? 'primary' : 'button');
  return (
    <>
      <button
        ref={button}
        type="button"
        className="t-chip"
        data-select=""
        data-on={current ? '' : undefined}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={current ? `${label}: ${current.label}` : undefined}
        onClick={() => setOpen(!isOpen)}
      >
        <span className="t-chip-text">
          {current?.label ?? label}
          {current?.count && (
            <>
              {' '}
              <small>{current.count}</small>
            </>
          )}
        </span>
        <Icon name="down" className="t-chevron" />
      </button>
      <Options
        label={label}
        items={items}
        value={value}
        onChoose={onValueChange}
        onLeave={() => setOpen(false)}
        anchor={button}
        isOpen={isOpen}
        maxHeight={520}
        minWidth={270}
        onClose={() => {
          setOpen(false);
          button.current?.focus({ preventScroll: true });
        }}
      />
    </>
  );
};
