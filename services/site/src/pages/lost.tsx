import { Ground, usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useState } from 'react';
import type { Lang } from '../content';
import { homeHref, pageHref } from '../address';
import { Lines } from '../sections/Lines';

const en = {
  tab: 'Page not found · Tupa',
  title: ['Nobody lives', '*at this address*'],
  lead: 'The page has moved, or the address has a typo.',
  home: 'Go home',
  help: 'Get help',
};
const zh: typeof en = {
  tab: '找不到页面 · Tupa',
  title: ['这个地址', '*没有人住*'],
  lead: '页面可能搬走了，也可能是地址写错了。',
  home: '回到首页',
  help: '寻求帮助',
};
export const LOST = { en, zh };

/**
 * A house where nobody lives: its door is shut and its light is off. Whoever turns to the way home
 * sees the door open and the light go on.
 */
export const Lost = ({ lang }: { lang: Lang }) => {
  const words = LOST[lang];
  const dark = usePrefersDark();
  const [near, setNear] = useState(false);
  return (
    <div className="wide import" data-beside>
      <div>
        <h1 className="t-title">
          <Lines of={words.title} />
        </h1>
        <p className="t-lead">{words.lead}</p>
        <div className="ways">
          <a
            className="cta"
            href={homeHref()}
            onPointerEnter={() => setNear(true)}
            onPointerLeave={() => setNear(false)}
            onFocus={() => setNear(true)}
            onBlur={() => setNear(false)}
          >
            {words.home}
          </a>
          <a href={pageHref('support')}>{words.help}</a>
        </div>
      </div>
      <div className="vacant" data-lit={near || undefined} aria-hidden="true">
        <Wall dark={dark} lamps={near ? lit : unlit} door={near ? 0.8 : 0} rim={24}>
          <div data-opening />
        </Wall>
        <Ground light="50%" />
      </div>
    </div>
  );
};
const lit = [1];
const unlit = [0];
