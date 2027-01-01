import { useTranslations } from '@tupa/app-web/i18n';
import { Popup } from '@tupa/controls';
import type { Editor } from '@tiptap/react';
import { useRef, useState, type ReactNode } from 'react';
import { canTurn, kindAt, kinds, turnInto, type BlockKind } from './blocks';
import { rowsOf } from './glide';
import { Sign } from './signs';

/** Every kind of line, with the present one marked. */
export function KindList({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const t = useTranslations('slash');
  const now = kindAt(editor.state);
  const turn = (kind: BlockKind) => {
    onDone();
    const settle = rowsOf(editor);
    if (kind !== now) turnInto(editor, kind);
    settle();
  };
  return kinds.map((kind) => (
    <button
      key={kind}
      type="button"
      className="t-option"
      aria-pressed={kind === now}
      onClick={() => turn(kind)}
    >
      <span className="n-sign">
        <Sign kind={kind} />
      </span>
      <span>
        <b>{t(kind)}</b>
      </span>
    </button>
  ));
}

/** A button that says what the line is, and makes something else of it. */
export function KindPicker({
  editor,
  className,
  pressed,
  children,
}: {
  editor: Editor;
  className?: string;
  pressed?: boolean;
  children: (kind: BlockKind) => ReactNode;
}) {
  const t = useTranslations('block');
  const names = useTranslations('slash');
  const [isOpen, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const kind = kindAt(editor.state);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={`${t('turn')}: ${names(kind)}`}
        aria-expanded={isOpen}
        data-on={pressed ? '' : undefined}
        disabled={!canTurn(editor.state)}
        onClick={() => setOpen(!isOpen)}
      >
        {children(kind)}
      </button>
      <Popup
        open={isOpen}
        onClose={() => setOpen(false)}
        anchor={button}
        minWidth={240}
        maxHeight={336}
        role="group"
        aria-label={t('turn')}
        // The words stay chosen.
        onMouseDown={(event) => event.preventDefault()}
      >
        <KindList editor={editor} onDone={() => setOpen(false)} />
      </Popup>
    </>
  );
}
