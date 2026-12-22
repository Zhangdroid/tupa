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

export const Lost = ({ lang }: { lang: Lang }) => {
  const words = LOST[lang];
  return (
    <div className="wide import">
      <h1 className="t-title">
        <Lines of={words.title} />
      </h1>
      <p className="t-lead">{words.lead}</p>
      <div className="ways">
        <a className="cta" href={homeHref()}>
          {words.home}
        </a>
        <a href={pageHref('support')}>{words.help}</a>
      </div>
    </div>
  );
};
