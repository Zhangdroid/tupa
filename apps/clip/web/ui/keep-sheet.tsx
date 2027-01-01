import { FormSheet, useSheets, type OpenSheet } from '@tupa/app-web/form';
import { useAppName } from '@tupa/app-web/session';
import { useTranslations } from '@tupa/app-web/i18n';
import { Button, changePage, Icon, Sheet, TextField, useField } from '@tupa/controls';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { addressesIn, addressesInFile, nameOf } from '../core/address';
import { hostOf } from '../core/page/article';
import { bookmarklet } from './hand-over';
import { useKeep } from './keep';

/** One address is kept at once. Before several are, someone looks at what a text really held. */
export function useKeepSome() {
  const keep = useKeep();
  const show = useSheets();
  return async (found: string[]) => {
    if (found.length < 2) return await keep(found);
    show((sheet) => <SeveralSheet {...sheet} found={found} />);
    return true;
  };
}

function SeveralSheet({ found, ...sheet }: OpenSheet & { found: string[] }) {
  const t = useTranslations('keep');
  const keep = useKeep();
  const [left, setLeft] = useState(found);
  return (
    <FormSheet
      {...sheet}
      onReopen={undefined}
      title={t('several', { count: left.length })}
      saveLabel={t('keep')}
      onSave={async () => !left.length || (await keep(left))}
    >
      <ul className="cl-several">
        {left.map((address) => (
          <li key={address}>
            <span>
              <b>{nameOf(address)}</b>
              <span>{hostOf(address)}</span>
            </span>
            <button
              type="button"
              aria-label={`${t('leave')}: ${nameOf(address)}`}
              onClick={() =>
                changePage(() =>
                  flushSync(() => setLeft((all) => all.filter((one) => one !== address))),
                )
              }
            >
              <Icon name="close" />
            </button>
          </li>
        ))}
      </ul>
    </FormSheet>
  );
}

/** One field. A pasted address is kept at once, because there is nothing else to say about it. */
export function KeepSheet(sheet: OpenSheet) {
  const t = useTranslations('keep');
  const show = useSheets();
  const keep = useKeepSome();
  const file = useRef<HTMLInputElement>(null);
  const field = useField('', (value) => (addressesIn(value).length ? null : t('invalid')));
  const take = async (found: string[]) => {
    sheet.onClose();
    await keep(found);
  };
  return (
    <FormSheet
      {...sheet}
      // An address that was not kept is not worth a way back.
      onReopen={undefined}
      title={t('title')}
      saveLabel={t(field.value.trim() ? 'keep' : 'paste')}
      onSave={async () => {
        let { value } = field;
        if (!value.trim()) {
          // Some browsers ask first, and some never allow it.
          value = (await navigator.clipboard?.readText?.().catch(() => '')) ?? '';
          const found = addressesIn(value);
          if (found.length) return await keep(found);
          if (value.trim()) field.setValue(value.trim().slice(0, 300));
          field.setError(t(value.trim() ? 'invalid' : 'nothing'));
          field.props.ref.current?.focus();
          return false;
        }
        if (!field.check()) return false;
        return await keep(addressesIn(value));
      }}
    >
      <TextField
        label={t('address')}
        example="example.com"
        inputMode="url"
        enterKeyHint="done"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        {...field.props}
        onPaste={(event) => {
          const found = addressesIn(event.clipboardData.getData('text'));
          if (!found.length || field.value.trim()) return;
          event.preventDefault();
          void take(found);
        }}
      />
      <button type="button" className="cl-other" onClick={() => file.current!.click()}>
        {t('fromFile')}
        <Icon name="right" />
      </button>
      <input
        ref={file}
        type="file"
        accept=".html,.htm,.csv,.txt,.md,.json"
        hidden
        onChange={(event) => {
          const [chosen] = event.target.files ?? [];
          event.target.value = '';
          void chosen?.text().then((text) => {
            const found = addressesInFile(text, chosen.name);
            if (found.length) return take(found);
            return field.setError(t('emptyFile'));
          });
        }}
      />
      <button
        type="button"
        className="cl-other cl-mouse-only"
        onClick={() => show((sheet) => <ButtonSheet {...sheet} />)}
      >
        {t('fromAnywhere')}
        <Icon name="right" />
      </button>
    </FormSheet>
  );
}

/** The button for the bar of bookmarks. It hands a page over as someone sees it. */
export function ButtonSheet({ open, onClose }: OpenSheet) {
  const t = useTranslations('button');
  const name = useAppName();
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('title')}
      footer={<Button onClick={onClose}>{t('done')}</Button>}
    >
      <div className="cl-button">
        <p>{t('drag')}</p>
        <a
          // React refuses such an address, and here it is the whole point.
          ref={(link) => link?.setAttribute('href', bookmarklet())}
          className="cl-drag"
          onClick={(event) => event.preventDefault()}
        >
          {name}
        </a>
        <p>{t('then')}</p>
      </div>
    </Sheet>
  );
}
