import {
  type ComponentPropsWithRef,
  type ReactNode,
  type RefObject,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { calm } from '../engine/motion';
import { useBrowserLayoutEffect, useControlled, useGlass } from '../hooks';
import { Icon, type IconName } from '../icon';

export interface FieldParts {
  label: ReactNode;
  /** An example, shown while the empty field has focus. */
  example?: ReactNode;
  /**
   * The message under an invalid field. Pass null while there is none: that keeps its line free, so
   * the layout does not jump when it appears. Leave it out for a field that cannot be invalid.
   */
  error?: string | null | undefined;
}

export const FieldFrame = ({
  label,
  example,
  error,
  opens = false,
  multiline = false,
  messageId,
  boxRef,
  icon,
  after,
  children,
}: FieldParts & {
  /** Makes room for the message only while there is one, for a field that is seldom wrong. */
  opens?: boolean;
  multiline?: boolean;
  icon?: IconName | undefined;
  /** Stands at the end of the field, such as a hint or a button. */
  after?: ReactNode;
  messageId: string;
  boxRef: RefObject<HTMLSpanElement | null>;
  children: ReactNode;
}) => {
  // The text stays while it fades out.
  const [message, setMessage] = useState(error);
  if (error && error !== message) setMessage(error);
  return (
    <label
      className={`t-field ${multiline ? 't-multiline' : ''}`}
      data-invalid={error ? '' : undefined}
    >
      <span
        ref={boxRef}
        className="t-field-box"
        data-glass="field"
        data-icon={icon ? '' : undefined}
      >
        {icon && <Icon name={icon} />}
        {children}
        <span className="t-field-label">{label}</span>
        {example && (
          <span className="t-field-example" aria-hidden="true">
            {example}
          </span>
        )}
        <span className="t-field-focus" />
        {after}
      </span>
      {(opens || error !== undefined) && (
        <span
          id={messageId}
          className="t-field-message"
          data-opens={opens ? '' : undefined}
          role="alert"
        >
          <span>{message}</span>
        </span>
      )}
    </label>
  );
};

export interface TextFieldProps
  extends Omit<ComponentPropsWithRef<'input'>, 'placeholder'>, FieldParts {
  icon?: IconName;
  /** A button at the end of the field, such as one that clears it or shows a map. */
  action?: { icon: IconName; label: string; onPress: () => void } | undefined;
}

/** A field with one line of text. For a day or a time use DateField and TimeField. */
export const TextField = ({
  label,
  example,
  error,
  type = 'text',
  icon,
  action,
  ...props
}: TextFieldProps) => {
  const box = useRef<HTMLSpanElement>(null);
  const messageId = useId();
  useGlass(box, 'field');
  return (
    <FieldFrame
      {...{ label, error, messageId, icon }}
      {...(example ? { example } : {})}
      boxRef={box}
      after={
        action && (
          <button
            type="button"
            className="t-field-action"
            aria-label={action.label}
            onClick={action.onPress}
          >
            <Icon name={action.icon} />
          </button>
        )
      }
    >
      <input
        {...props}
        type={type}
        placeholder=" "
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? messageId : undefined}
      />
    </FieldFrame>
  );
};

export interface TextAreaProps
  extends Omit<ComponentPropsWithRef<'textarea'>, 'placeholder'>, FieldParts {}

/** A field for longer text. It grows with its content. */
export const TextArea = ({ label, example, error, rows = 3, ...props }: TextAreaProps) => {
  const box = useRef<HTMLSpanElement>(null);
  const messageId = useId();
  useGlass(box, 'field');
  return (
    <FieldFrame
      {...{ label, error, messageId }}
      {...(example ? { example } : {})}
      boxRef={box}
      multiline
    >
      <textarea
        {...props}
        rows={rows}
        placeholder=" "
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? messageId : undefined}
      />
    </FieldFrame>
  );
};

/** A field that opens a popup instead of taking text, such as a day or a choice. */
export const ButtonField = ({
  label,
  text,
  isOpen,
  onPress,
  onArrow,
  error,
  popup,
  buttonRef,
  icon,
  after,
}: {
  label: ReactNode;
  /** What is chosen, or empty. */
  text: string;
  isOpen: boolean;
  onPress: () => void;
  /** The down arrow opens it as well. */
  onArrow?: () => void;
  error?: string | null | undefined;
  popup: 'dialog' | 'listbox';
  buttonRef: RefObject<HTMLButtonElement | null>;
  icon?: IconName | undefined;
  after?: ReactNode;
}) => {
  const box = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [message, setMessage] = useState(error);
  if (error && error !== message) setMessage(error);
  useGlass(box, 'field');
  return (
    <div className="t-field" data-invalid={error ? '' : undefined}>
      <span ref={box} className="t-field-box" data-glass="field" data-icon={icon ? '' : undefined}>
        {icon && <Icon name={icon} />}
        <button
          ref={buttonRef}
          type="button"
          className="t-field-button"
          data-filled={text ? '' : undefined}
          aria-haspopup={popup}
          aria-expanded={isOpen}
          aria-labelledby={`${id}label ${id}text`}
          aria-describedby={error ? `${id}error` : undefined}
          onClick={onPress}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' || isOpen) return;
            event.preventDefault();
            (onArrow ?? onPress)();
          }}
        >
          <span id={`${id}text`}>{text}</span>
        </button>
        <span className="t-field-label" id={`${id}label`}>
          {label}
        </span>
        <span className="t-field-focus" />
        {after}
      </span>
      {error !== undefined && (
        <span id={`${id}error`} className="t-field-message" role="alert">
          <span>{message}</span>
        </span>
      )}
    </div>
  );
};

/** Draws the attention to a field with a mistake. */
export const shake = (element: Element | null | undefined) => {
  if (calm()) return;
  element?.closest('.t-field-box')?.animate(
    [0, -4, 3, -1.5, 0.6, 0].map((x) => ({
      transform: `translateX(${x}px)`,
      easing: 'ease-in-out',
    })),
    { duration: 340 },
  );
};

export interface FieldState {
  value: string;
  setValue: (value: string) => void;
  /**
   * Returns whether the value is valid. When it is not, the message appears, the field shakes and
   * takes the focus.
   */
  check: () => boolean;
  /** Shows a message that did not come from `validate`, such as one from the server. */
  setError: (message: string | null) => void;
  /** Spread these on a TextField. */
  props: {
    ref: RefObject<HTMLInputElement | null>;
    value: string;
    error: string | null;
    onChange: (event: { target: { value: string } }) => void;
  };
}

/** State for one text field. `validate` returns a message, or null when the value is fine. */
export const useField = (
  initial: string,
  validate: (value: string) => string | null = () => null,
): FieldState => {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setOwnValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const setValue = (next: string) => {
    setOwnValue(next);
    // The error goes away as soon as the value is right, and never appears while typing.
    if (error && (!next || !validate(next))) setError(null);
  };
  return {
    value,
    setValue,
    setError,
    check: () => {
      const message = validate(value);
      setError(message);
      if (!message) return true;
      shake(ref.current);
      ref.current?.focus({ preventScroll: true });
      return false;
    },
    props: { ref, value, error, onChange: (event) => setValue(event.target.value) },
  };
};

export interface SearchFieldProps extends Omit<
  ComponentPropsWithRef<'input'>,
  'value' | 'defaultValue' | 'type' | 'aria-label'
> {
  /** Shown while empty and read by screen readers. */
  label: string;
  clearLabel: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
}

/** A search field whose clear button fades the old text out. */
export const SearchField = ({
  label,
  clearLabel,
  value: given,
  defaultValue = '',
  onValueChange,
  id,
  ref,
  ...props
}: SearchFieldProps) => {
  const [value, setValue] = useControlled(given, defaultValue, onValueChange);
  const [cleared, setCleared] = useState<string | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  useImperativeHandle(ref, () => input.current!, []);
  useGlass(box, 'field');
  useBrowserLayoutEffect(() => {
    if (cleared === null) return;
    const fade = copy.current?.animate([{ opacity: 1 }, { opacity: 0, filter: 'blur(2px)' }], {
      duration: calm() ? 1 : 150,
      fill: 'forwards',
      easing: 'ease-out',
    });
    if (fade) fade.onfinish = () => setCleared(null);
  }, [cleared]);
  const clear = () => {
    setCleared(value);
    setValue('');
    input.current?.focus({ preventScroll: true });
  };
  return (
    <div className="t-field t-search" id={id}>
      <span ref={box} className="t-field-box" data-glass="field">
        <Icon name="search" />
        <input
          autoComplete="off"
          enterKeyHint="search"
          {...props}
          ref={input}
          type="text"
          className={cleared === null ? '' : 't-clearing'}
          placeholder={label}
          aria-label={label}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            props.onKeyDown?.(event);
            // The first press takes the words away, the next one closes the sheet around them.
            if (event.key !== 'Escape' || !value || event.defaultPrevented) return;
            event.preventDefault();
            event.stopPropagation();
            clear();
          }}
        />
        <button type="button" className="t-field-clear" aria-label={clearLabel} onClick={clear}>
          <Icon name="close" />
        </button>
        <span className="t-field-focus" />
        {cleared !== null && (
          <span ref={copy} className="t-clearing-text" aria-hidden="true">
            {cleared}
          </span>
        )}
      </span>
    </div>
  );
};
