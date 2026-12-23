import { useRef, useState } from 'react';
import { docHref } from '../address';
import type { Lang } from '../content';
import still from '../models/house.webp';
import { Headline } from '../sections/Headline';
import { Letter } from '../sections/Letter';
import { Words } from '../sections/Lines';
import { Places } from '../sections/Places';
import { Steps } from '../sections/Steps';
import { useModel } from '../sections/useModel';

/** In the order of `places` below. `shape` is its model in scene/host-stage.ts, `steps` the part of the guide. */
const PLACES = [
  { icon: 'computer', shape: 0, steps: '#computer' },
  { icon: 'cloud', shape: 3, steps: '#cloudflare' },
  { icon: 'nas', shape: 1, steps: '#nas' },
  { icon: 'server', shape: 2, steps: '#aws' },
] as const;

const en = {
  tab: 'Install · Tupa',
  title: ['Pick a place,', '*send one letter*'],
  lead: '*Claude Code, Codex* or another AI that can use your computer does the rest. It shows you a plan and starts *only after your yes*.',
  label: 'Where Tupa will live',
  month: 'a month',
  places: [
    {
      name: 'This computer',
      note: 'Good for a first look',
      asks: 'Almost nothing. It may need to install a few free programs.',
      cost: '$0',
      prompt: 'Set up Tupa for me on this computer. Follow https://tupa.one/setup.md',
      self: 'steps for a computer',
      picture: 'A laptop with a lit door inside',
    },
    {
      name: 'Cloudflare',
      note: 'Reach it from anywhere',
      asks: 'A name for your address, and your own account with a payment method.',
      cost: '$0',
      prompt: 'Set up Tupa for me on Cloudflare. Follow https://tupa.one/setup.md',
      self: 'steps for Cloudflare',
      picture: 'A cloud with a lit door inside',
    },
    {
      name: 'A NAS at home',
      note: 'Stays in your house',
      asks: 'How to reach your NAS, and whether you want to use it away from home.',
      cost: 'About $2',
      prompt: 'Set up Tupa for me on my NAS. Follow https://tupa.one/setup.md',
      self: 'steps for a NAS',
      picture: 'A storage box with a lit door inside',
    },
    {
      name: 'AWS',
      note: 'New, not yet tested',
      asks: 'Your own AWS account, and a domain that belongs to you.',
      cost: 'About $8',
      prompt: 'Set up Tupa for me on AWS. Follow https://tupa.one/setup.md',
      self: 'steps for AWS',
      picture: 'A server with a lit door inside',
    },
  ],
  /** The second one says what the chosen place `asks`. */
  steps: [
    { title: 'Send the letter', text: 'Paste it into Claude Code, Codex or a similar AI.' },
    { title: 'Answer a few questions', text: '' },
    { title: 'Watch it build', text: 'It sets up the server and checks that it works.' },
    { title: 'Move in', text: 'You create the first account yourself. Nobody else has the key.' },
  ],
  self: ['Rather do it yourself? Follow the ', '.'],
  cost: 'What it costs in detail',
};
const zh: typeof en = {
  tab: '安装 · Tupa',
  title: ['选个地方，', '*寄出一封信*'],
  lead: '剩下的交给 *Claude Code、Codex* 或其他能操作你电脑的 AI。它先给你看计划，*你同意之后*才动手。',
  label: 'Tupa 放在哪里',
  month: '每月',
  places: [
    {
      name: '这台电脑',
      note: '适合先看看',
      asks: '几乎什么都不用，可能要装几个免费的程序。',
      cost: '0 美元',
      prompt: '帮我把 Tupa 装在这台电脑上，照着 https://tupa.one/setup.md 做。',
      self: '电脑上的安装步骤',
      picture: '一台笔记本电脑，里面有一扇亮着灯的门',
    },
    {
      name: 'Cloudflare',
      note: '在哪儿都能连',
      asks: '给地址起个名字，用你自己的账号，账号要绑定付款方式。',
      cost: '0 美元',
      prompt: '帮我把 Tupa 装在 Cloudflare 上，照着 https://tupa.one/setup.md 做。',
      self: 'Cloudflare 上的安装步骤',
      picture: '一朵云，里面有一扇亮着灯的门',
    },
    {
      name: '家里的 NAS',
      note: '所有东西都留在家里',
      asks: '怎么连到你的 NAS，出门时要不要用。',
      cost: '约 2 美元',
      prompt: '帮我把 Tupa 装在家里的 NAS 上，照着 https://tupa.one/setup.md 做。',
      self: 'NAS 上的安装步骤',
      picture: '一台存储设备，里面有一扇亮着灯的门',
    },
    {
      name: 'AWS',
      note: '刚做好，还没有实测',
      asks: '你自己的 AWS 账号，和一个你自己的域名。',
      cost: '约 8 美元',
      prompt: '帮我把 Tupa 装在 AWS 上，照着 https://tupa.one/setup.md 做。',
      self: 'AWS 上的安装步骤',
      picture: '一台服务器，里面有一扇亮着灯的门',
    },
  ],
  steps: [
    { title: '寄出这封信', text: '贴进 Claude Code、Codex 或类似的 AI。' },
    { title: '回答几个问题', text: '' },
    { title: '看它动工', text: '它装好服务器，再检查一遍能不能用。' },
    { title: '搬进去', text: '第一个账号由你自己创建，钥匙只在你手里。' },
  ],
  self: ['想自己动手？照着', '做就行。'],
  cost: '每月花多少钱，怎么算的',
};
export const INSTALL = { en, zh };

const ICONS = PLACES.map(({ icon }) => icon);

export const Install = ({ lang }: { lang: Lang }) => {
  const words = INSTALL[lang];
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useModel(canvas, still, { name: '__install' });
  const [at, setAt] = useState(0);
  const place = words.places[at]!;
  return (
    <div className="wide install">
      <div className="pick">
        <header>
          <Headline as="h1" of={words.title} />
          <p className="t-lead">
            <Words of={words.lead} />
          </p>
        </header>
        <Places
          of={words.places.map(({ name, note, cost }) => ({
            name,
            note,
            end: (
              <span className="price">
                <b>{cost}</b>
                <small>{words.month}</small>
              </span>
            ),
          }))}
          icons={ICONS}
          label={words.label}
          value={at}
          onChange={(next) => {
            setAt(next);
            model.show(PLACES[next]!.shape);
          }}
          {...model.near}
        />
        <div className="send">
          <Letter>{place.prompt}</Letter>
          <canvas ref={canvas} role="img" aria-label={place.picture} {...model.lean} />
        </div>
      </div>
      <Steps of={words.steps.map((step) => ({ ...step, text: step.text || place.asks }))} />
      <div className="by-hand">
        <p>
          {words.self[0]}
          <a href={docHref('install') + PLACES[at]!.steps}>{place.self}</a>
          {words.self[1]}
        </p>
        <a href={docHref('cost')}>{words.cost}</a>
      </div>
    </div>
  );
};
