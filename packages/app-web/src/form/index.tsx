import { AsyncButton, Button, HoldButton, Sheet, type SheetProps } from '@tupa/controls';
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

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

/**
 * A form in a bottom sheet: fields, one main action, and deleting where it applies. `locked` says
 * why nothing can be changed. The fields then only show what is saved.
 */
export function FormSheet({
  open,
  onClose,
  title,
  children,
  locked,
  ...actions
}: {
  open: boolean;
  onClose: () => void;
  title: SheetProps['title'];
  children: ReactNode;
  locked?: string | undefined;
  onSave: Save;
  saveLabel?: string;
  onDelete?: () => void;
}) {
  const t = useTranslations('common');
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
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
      <fieldset className="a-form" disabled={Boolean(locked)}>
        {children}
      </fieldset>
    </Sheet>
  );
}

/** Two short fields side by side, such as a start and an end. */
export const FieldPair = ({ children }: { children: ReactNode }) => (
  <div className="a-pair">{children}</div>
);

/** A label over a set of choices. */
export const Choices = ({ label, children }: { label: string; children: ReactNode }) => (
  <fieldset className="a-choices">
    <legend>{label}</legend>
    <div>{children}</div>
  </fieldset>
);
