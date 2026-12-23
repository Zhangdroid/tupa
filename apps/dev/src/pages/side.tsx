import { Icon } from '@tupa/controls';
import { useLayoutEffect, useRef, useState } from 'react';

export interface SideGroup {
  title: string;
  /** Without it the title only opens and closes the group. */
  href?: string;
  items: { title: string; href: string }[];
}

/** The menu at the side of the API and the guides. It stays while the pages beside it change. */
export const Side = ({
  label,
  groups,
  path,
}: {
  label: string;
  groups: SideGroup[];
  path: string;
}) => {
  const menu = useRef<HTMLElement>(null);
  const here = groups.find(
    ({ href, items }) => href === path || items.some((item) => item.href === path),
  )?.title;
  const [open, setOpen] = useState(() => new Set(here ? [here] : []));
  // Arriving in a group opens it. The others stay as they are, so that no line runs away.
  const [last, setLast] = useState(here);
  if (last !== here) {
    setLast(here);
    if (here) setOpen(new Set(open).add(here));
  }
  const toggle = (title: string) => {
    const next = new Set(open);
    if (!next.delete(title)) next.add(title);
    setOpen(next);
  };
  // The open page is in view, also for someone who came by a link or the search.
  useLayoutEffect(() => {
    const box = menu.current!;
    const line = box.querySelector<HTMLElement>('[aria-current]');
    if (!line) return;
    const [frame, own] = [box.getBoundingClientRect(), line.getBoundingClientRect()];
    if (own.top < frame.top || own.bottom > frame.bottom - 20)
      box.scrollTop += own.top - frame.top - frame.height / 3;
  }, [path]);
  return (
    <nav ref={menu} className="side" aria-label={label}>
      <ul>
        {groups.map(({ title, href, items }) => {
          const isOpen = open.has(title);
          const name = (
            <>
              <Icon name="right" />
              <span>{title}</span>
            </>
          );
          return (
            <li key={title} data-open={isOpen || undefined}>
              {href ? (
                <a
                  href={href}
                  aria-current={href === path ? 'page' : undefined}
                  aria-expanded={isOpen}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || (isOpen && href !== path)) return;
                    if (href === path) event.preventDefault();
                    toggle(title);
                  }}
                >
                  {name}
                </a>
              ) : (
                <button type="button" aria-expanded={isOpen} onClick={() => toggle(title)}>
                  {name}
                </button>
              )}
              <div inert={!isOpen}>
                <ul>
                  {items.map((item) => (
                    <li key={item.href}>
                      <a href={item.href} aria-current={item.href === path ? 'page' : undefined}>
                        {item.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};

/** The page that follows in the menu. */
export const Onward = ({
  groups,
  path,
  label,
}: {
  groups: SideGroup[];
  path: string;
  label: string;
}) => {
  const all = groups.flatMap(({ title, href, items }) => [
    ...(href ? [{ title, href }] : []),
    ...items,
  ]);
  const next = all[all.findIndex(({ href }) => href === path) + 1];
  return (
    next && (
      <a className="onward" href={next.href}>
        <small>{label}</small>
        <b>{next.title}</b>
      </a>
    )
  );
};
