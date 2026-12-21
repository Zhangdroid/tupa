import { AsyncButton, HoldButton, Sheet, type SheetProps } from '@tupa/controls';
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
        {t('saveFailed')}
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
          onError={(error) => setFailed(!(error instanceof Invalid))}
        >
          {saveLabel ?? t('save')}
        </AsyncButton>
      </div>
    </div>
  );
}
class Invalid extends Error {}

/** A form in a bottom sheet: fields, one main action, and deleting where it applies. */
export function FormSheet({
  open,
  onClose,
  title,
  children,
  ...actions
}: {
  open: boolean;
  onClose: () => void;
  title: SheetProps['title'];
  children: ReactNode;
  onSave: Save;
  saveLabel?: string;
  onDelete?: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={title}
      footer={<FormActions {...actions} onSaved={onClose} />}
    >
      <div className="a-form">{children}</div>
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
