import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useControlled } from '../hooks';
import { Icon, type IconName } from '../icon';
import { ButtonField } from './field';
import { Popup } from './popup';

export interface SelectItem<T extends string> {
  value: T;
  label: string;
  /** A second line, such as the weekday of a day. */
  detail?: string;
  icon?: IconName;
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
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', time: 0 });
  const id = useId();
  const current = items.find((item) => item.value === selected);

  useEffect(() => {
    if (!isOpen) return;
    const option =
      list.current?.querySelector<HTMLElement>('[aria-selected="true"]') ??
      list.current?.querySelector<HTMLElement>('button');
    option?.focus({ preventScroll: true });
    const popup = option?.closest('.t-popup');
    if (option && popup) popup.scrollTop = option.offsetTop - 120;
  }, [isOpen]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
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
    } else if (event.key === 'Tab') setOpen(false);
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
    <div ref={root}>
      <ButtonField
        {...{ label, error, isOpen, icon }}
        text={current?.label ?? ''}
        popup="listbox"
        buttonRef={button}
        onPress={() => setOpen(!isOpen)}
        after={<Icon name="down" className="t-field-chevron" />}
      />
      <Popup open={isOpen} onClose={close} anchor={button} minWidth={220} maxHeight={340}>
        <div
          ref={list}
          role="listbox"
          id={id}
          aria-label={typeof label === 'string' ? label : undefined}
          className="t-options"
          onKeyDown={onKeyDown}
        >
          {items.map((item) => (
            <button
              key={item.value}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={item.value === selected}
              className="t-option"
              onClick={() => {
                setSelected(item.value);
                close();
              }}
            >
              {item.icon && <Icon name={item.icon} />}
              <span>
                <b>{item.label}</b>
                {item.detail && <small>{item.detail}</small>}
              </span>
              <Icon name="check" className="t-option-check" />
            </button>
          ))}
        </div>
      </Popup>
    </div>
  );
};
