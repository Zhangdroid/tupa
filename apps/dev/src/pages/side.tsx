import { PathFold, type PathGroup, PathNav } from '@tupa/controls';
import type { ReactNode } from 'react';

/**
 * A page with the list of all others beside it. The list stays while the pages change. On a phone it
 * folds away above them.
 */
export const Shelf = ({
  label,
  all,
  groups,
  path,
  next,
  dense = false,
  children,
}: {
  label: string;
  /** Opens the list on a phone, where no page of it is open. */
  all: string;
  groups: PathGroup[];
  path: string;
  /** Stands above the name of the page that follows. */
  next: string;
  dense?: boolean;
  children: ReactNode;
}) => {
  const here = groups.find(
    ({ href, pages }) => href === path || pages.some((one) => one.href === path),
  );
  const page = here?.pages.find(({ href }) => href === path);
  const list = <PathNav label={label} groups={groups} at={path} dense={dense} />;
  return (
    <div className="shelf" data-area>
      <div className="side">{list}</div>
      <PathFold label={[here?.label, page?.label].filter(Boolean).join(' · ') || all}>
        {list}
      </PathFold>
      <div data-view>
        {children}
        <Onward groups={groups} path={path} label={next} />
      </div>
    </div>
  );
};

/** The page that follows in the menu. */
const Onward = ({ groups, path, label }: { groups: PathGroup[]; path: string; label: string }) => {
  const all = groups.flatMap(({ label, href, pages }) => [
    ...(href ? [{ label, href }] : []),
    ...pages,
  ]);
  const next = all[all.findIndex(({ href }) => href === path) + 1];
  return (
    next && (
      <a className="onward" href={next.href}>
        <small>{label}</small>
        <b>{next.label}</b>
      </a>
    )
  );
};
