import { IconButton, SearchField, Sheet } from '@tupa/controls';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, repository } from '../built';
import { useCopy } from '../content';
import { entriesOf, find } from '../find';

/** What the button in the navigation opens, and the keys `/` and Command-K anywhere. */
export const Search = ({
  open,
  onOpenChange: setOpen,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { search: words, nav } = useCopy();
  const router = useRouter();
  const [asked, setAsked] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const entries = useMemo(() => entriesOf(api, repository), []);
  const searching = Boolean(asked.trim());
  const found = searching ? find(entries, asked) : [];
  const links = searching
    ? found.map(({ kind, title, about, href }) => ({
        href,
        title,
        detail: kind === 'request' ? about : words.kinds[kind],
      }))
    : (['start', 'api', 'guides'] as const).map((key) => ({
        href: `/${key}`,
        title: nav[key],
        detail: undefined,
      }));
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const writing = (event.target as Element).closest?.('input, textarea');
      if (
        (event.key === 'k' && (event.metaKey || event.ctrlKey)) ||
        (event.key === '/' && !writing)
      ) {
        event.preventDefault();
        setOpen(true);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [setOpen]);
  useEffect(() => {
    if (open) field.current?.focus({ preventScroll: true });
  }, [open]);
  const leave = (href: string) => {
    setOpen(false);
    router.history.push(href);
  };
  return (
    <>
      <Sheet
        id="dev-search"
        open={open}
        onOpenChange={setOpen}
        title={
          <span className="find-title">
            {words.title}
            <IconButton
              icon="close"
              variant="ghost"
              label={words.close}
              onClick={() => setOpen(false)}
            />
          </span>
        }
      >
        <form
          className="found"
          onSubmit={(event) => {
            event.preventDefault();
            if (found[0]) leave(found[0].href);
          }}
        >
          <SearchField
            autoComplete="off"
            spellCheck={false}
            ref={field}
            label={words.label}
            clearLabel={words.clear}
            value={asked}
            onValueChange={setAsked}
          />
          <ul className="find-links">
            {links.map(({ title, detail, href }) => (
              <li key={href}>
                <a
                  href={href}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                    event.preventDefault();
                    leave(href);
                  }}
                >
                  <b>{title}</b>
                  {detail && <small>{detail}</small>}
                </a>
              </li>
            ))}
          </ul>
          {asked.trim() && !found.length && <p role="status">{words.none}</p>}
        </form>
      </Sheet>
    </>
  );
};
