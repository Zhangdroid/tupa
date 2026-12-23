import { IconButton, SearchField, Sheet } from '@tupa/controls';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, repository } from '../built';
import { useCopy } from '../content';
import { entriesOf, find } from '../find';

export const Search = () => {
  const { search: words } = useCopy();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const entries = useMemo(() => entriesOf(api, repository), []);
  const found = find(entries, asked);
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
  }, []);
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  const leave = (href: string) => {
    setOpen(false);
    router.history.push(href);
  };
  return (
    <>
      <IconButton
        className="find"
        icon="search"
        label={words.open}
        variant="ghost"
        onClick={() => setOpen(true)}
      />
      <Sheet open={open} onOpenChange={setOpen} title={words.title}>
        <form
          className="found"
          onSubmit={(event) => {
            event.preventDefault();
            if (found[0]) leave(found[0].href);
          }}
        >
          <SearchField
            ref={field}
            label={words.label}
            clearLabel={words.clear}
            value={asked}
            onValueChange={setAsked}
          />
          <ul className="board">
            {found.map(({ kind, title, about, href }) => (
              <li key={href}>
                <a
                  href={href}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey) return;
                    event.preventDefault();
                    leave(href);
                  }}
                >
                  <b>{title}</b>
                  <small>{kind === 'request' ? about : words.kinds[kind]}</small>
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
