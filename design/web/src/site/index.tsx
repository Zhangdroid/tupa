import { type MouseEvent, type ReactNode, useEffect, useRef } from 'react';
import { Ground } from '../controls/decoration';
import type { Scene } from '../engine/glass';
import { calm } from '../engine/motion';
import { addScene } from '../engine/stage';
import { Icon } from '../icon';

/*
 * What every website of Tupa has in common: the logo that moves into the navigation, and the end of
 * a page. The styles are in `site.css`. An app has neither of them.
 */

/** Keeps room for the logo in the navigation. Pass it to the `brand` of the `Dock`. */
export const Berth = () => <span className="berth" />;

/**
 * It stands in the corner and moves into the navigation once `data-inside` is on the page, see
 * `useInside`. `after` is what follows the name of the house, such as “Developer”.
 */
export const Logo = ({
  href,
  src,
  label = 'Tupa',
  after,
  onClick,
}: {
  href: string;
  src: string;
  label?: string;
  after?: string;
  onClick?: (event: MouseEvent) => void;
}) => (
  <a className="logo" href={href} aria-label={label} onClick={onClick}>
    <img src={src} alt="" width="40" height="40" />
    <span>
      Tupa{after && ' '}
      {after && <span>{after}</span>}
    </span>
  </a>
);

/** Sends the logo into the navigation as soon as someone scrolls, and back at the top. */
export const useInside = () =>
  useEffect(() => {
    const { documentElement: html } = document;
    const onScroll = () => html.toggleAttribute('data-inside', scrollY > 60);
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);

/** The widest corner of the footer, in pixels. */
const CORNER = 56;
/** The color of the footer in the canvas too, so the shadow of the navigation falls on it. */
const FLOOR: Scene = {
  start: () => {},
  draw: (gl, { framebuffer, viewport: [x, y, width, height], ratio }) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.enable(gl.SCISSOR_TEST);
    gl.clearColor(13 / 255, 29 / 255, 25 / 255, 1);
    // A cross, which leaves out the round corners.
    const corner = Math.round(CORNER * ratio);
    gl.scissor(x, y + corner, width, Math.max(0, height - corner * 2));
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.scissor(x + corner, y, Math.max(0, width - corner * 2), height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
  },
};

export interface FootLink {
  label: string;
  href: string;
  onClick?: (event: MouseEvent) => void;
}

/** The end of every page: a last sentence, the ways on, and the door that leads back up. */
export const Foot = ({
  line,
  groups,
  note,
  top,
  onTop = () => scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }),
}: {
  line: ReactNode;
  groups: readonly { title: string; links: readonly FootLink[] }[];
  note: ReactNode;
  /** The words of the button that leads back to the top. */
  top: string;
  onTop?: () => void;
}) => {
  const ground = useRef<HTMLElement>(null);
  useEffect(() => addScene(ground.current!, FLOOR, () => false), []);
  return (
    <footer ref={ground} className="house-foot">
      <div className="wide">
        <div className="foot">
          <p className="line">{line}</p>
          {groups.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <h3>{title}</h3>
              {links.map(({ label, ...link }) => (
                <a key={link.href} {...link}>
                  {label}
                </a>
              ))}
            </nav>
          ))}
        </div>
        <div className="base">
          <p>{note}</p>
          <button type="button" onClick={() => onTop()}>
            {top}
            <Icon name="arrow-up" />
          </button>
        </div>
      </div>
      <div className="sign">
        {/* The button above says the same, so this one is only for the pointer. */}
        <button
          type="button"
          className="door"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => onTop()}
        />
        <Ground light="50%" stones />
      </div>
    </footer>
  );
};
