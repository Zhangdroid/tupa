import { AsyncButton, Button, HoldButton, Sheet, toast, type SheetProps } from '@tupa/controls';
import { createContext, Fragment, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { useSheetStack, type OpenSheet } from './stack';

export { point, useChecked } from './checked';
export { useLayers } from './layers';
export { useSheetStack, type OpenSheet };

/** Return false from `onSave` when a field is not valid. The form stays open. */
export type Save = () => Promise<boolean | void> | boolean | void;

/** Keeps what was typed when saving fails, and says so next to the button. */
export function FormActions({
  onSave,
  onSaved,
  saveLabel,
  onDelete,
}: {
  onSave: Save;
  onSaved?: () => void;
  saveLabel?: string;
  onDelete?: () => void;
}) {
  const t = useTranslations('common');
  const [failed, setFailed] = useState(false);
  return (
    <div className="a-form-actions">
      <p role="alert" data-shown={failed || undefined}>
        <span>{t('saveFailed')}</span>
      </p>
      <div>
        {onDelete && <HoldButton onConfirm={onDelete}>{t('deleteHold')}</HoldButton>}
        <AsyncButton
          variant="primary"
          busy={t('saving')}
          done={t('saved')}
          action={async () => {
            setFailed(false);
            if ((await onSave()) === false) throw new Invalid();
            onSaved?.();
          }}
          onError={(error) => {
            if (error instanceof Invalid) return;
            // The person sees what to do. The reason is for whoever looks into it.
            console.error(error);
            setFailed(true);
          }}
        >
          {saveLabel ?? t('save')}
        </AsyncButton>
      </div>
    </div>
  );
}
class Invalid extends Error {}

/** Everything a form holds at the moment, read from its controls. */
const contentOf = (form: HTMLElement) =>
  [
    ...form.querySelectorAll<HTMLElement>(
      'input, textarea, select, .t-field-button, .t-token, [aria-pressed], [aria-checked]',
    ),
  ]
    .map((one) =>
      one.matches('[type=checkbox], [type=radio]')
        ? (one as HTMLInputElement).checked
        : 'value' in one && one.matches('input, textarea, select')
          ? one.value
          : `${one.ariaPressed}${one.ariaChecked}${one.matches('button') ? '' : one.textContent}`,
    )
    .join('\n');

/**
 * A form in a bottom sheet: fields, one main action, and deleting where it applies. `locked` says
 * why nothing can be changed. The fields then only show what is saved. A form that closes with
 * something in it that is not saved says so, and undo brings it back.
 */
export function FormSheet({
  open,
  onClose,
  onReopen,
  isBegun = false,
  title,
  children,
  below,
  locked,
  ...actions
}: {
  open: boolean;
  onClose: () => void;
  onReopen?: (() => void) | undefined;
  /** It opened with words that are saved nowhere, so closing it loses them too. */
  isBegun?: boolean;
  title: SheetProps['title'];
  children: ReactNode;
  /** What stays in use while the fields are locked, such as a file to open. */
  below?: ReactNode;
  locked?: string | undefined;
  onSave: Save;
  saveLabel?: string;
  onDelete?: () => void;
}) {
  const t = useTranslations('common');
  const form = useRef<HTMLFieldSetElement>(null);
  const before = useRef<string>(undefined);
  // What the app fills in by itself after opening is not the work of the person, so the form is
  // read when they first touch it.
  useEffect(() => {
    const body = form.current!;
    const read = () => (before.current ??= contentOf(body));
    const events = ['pointerdown', 'keydown', 'focusin'] as const;
    for (const event of events) body.addEventListener(event, read, true);
    return () => {
      for (const event of events) body.removeEventListener(event, read, true);
    };
  }, []);
  const leave = () => {
    const changed =
      isBegun || (before.current !== undefined && before.current !== contentOf(form.current!));
    onClose();
    if (changed && !locked && onReopen) toast(t('unsaved'), { onUndo: onReopen });
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && leave()}
      title={title}
      footer={
        locked ? (
          <div className="a-form-actions">
            <div>
              <Button onClick={onClose}>{t('close')}</Button>
            </div>
          </div>
        ) : (
          <FormActions {...actions} onSaved={onClose} />
        )
      }
    >
      {locked && <p className="a-form-note">{locked}</p>}
      <fieldset
        ref={form}
        className="a-form"
        disabled={Boolean(locked)}
        onKeyDown={(event) => {
          // Return saves from a field of one line, as in any form. In a longer text it begins a new
          // line, and together with Ctrl or Command it saves from there too.
          const { key, ctrlKey, metaKey, nativeEvent, target } = event;
          if (key !== 'Enter' || event.defaultPrevented || nativeEvent.isComposing) return;
          const isLine =
            target instanceof HTMLInputElement && !target.matches('[type=checkbox], [type=radio]');
          if (!isLine && !((ctrlKey || metaKey) && target instanceof HTMLTextAreaElement)) return;
          // The keyboard of a phone has this key to go away.
          if (matchMedia('(pointer: coarse)').matches) return;
          event.preventDefault();
          event.currentTarget
            .closest('dialog')
            ?.querySelector<HTMLButtonElement>('.a-form-actions .t-button:last-child')
            ?.click();
        }}
      >
        {children}
      </fieldset>
      {below}
    </Sheet>
  );
}

/** Two short fields side by side, such as a start and an end. */
export const FieldPair = ({
  children,
  leads,
}: {
  children: ReactNode;
  /** The first one has more to say, such as a day with its weekday. */
  leads?: boolean;
}) => (
  <div className="a-pair" data-leads={leads || undefined}>
    {children}
  </div>
);

/** A label over a set of choices. */
export const Choices = ({ label, children }: { label: string; children: ReactNode }) => (
  <fieldset className="a-choices">
    <legend>{label}</legend>
    <div>{children}</div>
  </fieldset>
);

/** A field lights up for a moment when a sentence fills it in. */
export const Took = ({ on, children }: { on: boolean; children: ReactNode }) => (
  <div className="a-took" data-on={on || undefined}>
    {children}
  </div>
);

type ShowSheet = (render: (sheet: OpenSheet) => ReactNode) => void;
const SheetContext = createContext<ShowSheet>(() => {});

/**
 * Opens a sheet from any screen: `show((sheet) => <BookForm {...sheet} book={book} />)`. Each call
 * starts a new form.
 */
export const useSheets = () => use(SheetContext);

/** Holds the sheets of an app. */
export function SheetsProvider({ children }: { children: ReactNode }) {
  const { entries, show } = useSheetStack<(sheet: OpenSheet) => ReactNode>();
  return (
    <SheetContext value={show}>
      {children}
      {entries.map(({ value: render, key, sheet }) => (
        <Fragment key={key}>{render(sheet)}</Fragment>
      ))}
    </SheetContext>
  );
}
