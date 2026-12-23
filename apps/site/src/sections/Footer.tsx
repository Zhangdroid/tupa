import { addScene, calm, Ground, Icon, type Scene } from '@tupa/controls';
import { type MouseEvent, useEffect, useRef } from 'react';
import { DEV, homeHref, pageHref, SOURCE } from '../address';
import type { Part } from '../App';
import { useCopy } from '../content';
import { Lines } from './Lines';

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

/** The end of every page. `onOpen` scrolls to a part of the home page, if that is where it is. */
export const Footer = ({ onOpen }: { onOpen?: (part: Part) => void }) => {
  const { nav, footer } = useCopy();
  const ground = useRef<HTMLElement>(null);
  useEffect(() => addScene(ground.current!, FLOOR, () => false), []);
  const go = (part: Part) => (event: MouseEvent) => {
    if (!onOpen || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onOpen(part);
  };
  const top = () =>
    onOpen ? onOpen('top') : scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
  return (
    <footer ref={ground}>
      <div className="wide">
        <div className="foot">
          <p className="line">
            <Lines of={footer.line} />
          </p>
          <nav aria-label={footer.explore}>
            <h3>{footer.explore}</h3>
            {(['home', 'agents', 'start'] as const).map((part) => (
              <a key={part} href={homeHref(part)} onClick={go(part)}>
                {part === 'start' ? nav.install : nav[part]}
              </a>
            ))}
            <a href={pageHref('apps')}>{nav.apps}</a>
          </nav>
          <nav aria-label={footer.more}>
            <h3>{footer.more}</h3>
            <a href={pageHref('docs')}>{nav.docs}</a>
            <a href={DEV}>{footer.developers}</a>
            <a href={SOURCE}>GitHub</a>
            <a href={pageHref('support')}>{footer.support}</a>
            <a href={pageHref('privacy')}>{footer.privacy}</a>
            <a href={pageHref('terms')}>{footer.terms}</a>
          </nav>
        </div>
        <div className="base">
          <p>{footer.source}</p>
          <button type="button" onClick={() => top()}>
            {footer.top}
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
          onClick={() => top()}
        />
        <Ground light="50%" stones />
      </div>
    </footer>
  );
};
