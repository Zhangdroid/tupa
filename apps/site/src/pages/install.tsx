import { useRef, useState } from 'react';
import { docHref } from '../address';
import type { Lang } from '../content';
import { count } from '../count';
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
  title: ['Tell your AI,', '*it moves you in*'],
  lead: 'Give this to *Claude Code, Codex* or another AI that can use your computer. It shows you a plan and starts *only after your yes*.',
  prompt: 'Set up Tupa for me. Follow https://tupa.one/setup.md',
  free: '*Tupa is free and open source.* There is nothing to pay us.',
  label: 'Where it can live',
  choose: 'Your AI will ask. If you already know, choose here and the letter says so.',
  places: [
    {
      name: 'This computer',
      note: 'Good for a first look',
      asks: 'Almost nothing. It may need to install a few free programs.',
      cost: 'Costs nothing',
      prompt: 'Set up Tupa for me on this computer. Follow https://tupa.one/setup.md',
      self: 'steps for a computer',
      picture: 'A laptop with a lit door inside',
    },
    {
      name: 'Cloudflare',
      note: 'Reach it from anywhere',
      asks: 'A name for your address, and your own account with a payment method.',
      cost: 'Its free plan is usually enough',
      prompt: 'Set up Tupa for me on Cloudflare. Follow https://tupa.one/setup.md',
      self: 'steps for Cloudflare',
      picture: 'A cloud with a lit door inside',
    },
    {
      name: 'A NAS at home',
      note: 'Stays in your house',
      asks: 'How to reach your NAS, and whether you want to use it away from home.',
      cost: 'Electricity, about $2 a month',
      prompt: 'Set up Tupa for me on my NAS. Follow https://tupa.one/setup.md',
      self: 'steps for a NAS',
      picture: 'A storage box with a lit door inside',
    },
    {
      name: 'AWS',
      note: 'New, not yet tested',
      asks: 'Your own AWS account, and a domain that belongs to you.',
      cost: 'About $8 a month, to AWS',
      prompt: 'Set up Tupa for me on AWS. Follow https://tupa.one/setup.md',
      self: 'steps for AWS',
      picture: 'A server with a lit door inside',
    },
  ],
  /** What it asks without a chosen place. With one, the second step says what that place `asks`. */
  asks: 'Where Tupa should live, and the few things that place needs.',
  steps: [
    { title: 'Send the letter', text: 'Paste it into Claude Code, Codex or a similar AI.' },
    { title: 'Answer a few questions', text: '' },
    { title: 'Watch it build', text: 'It sets up the server and checks that it works.' },
    { title: 'Move in', text: 'You create the first account yourself. Nobody else has the key.' },
  ],
  self: ['Rather do it yourself? Follow the ', '.'],
  byHand: 'steps',
  cost: 'What each place charges, in detail',
};
const zh: typeof en = {
  tab: '安装 · Tupa',
  title: ['告诉你的 AI，', '*它帮你搬进来*'],
  lead: '把这段话交给 *Claude Code、Codex* 或其他能操作你电脑的 AI。它先给你看计划，*你同意之后*才动手。',
  prompt: '帮我安装 Tupa，照着 https://tupa.one/setup.md 做。',
  free: '*Tupa 免费、开源。*不用付钱给我们。',
  label: '可以放在哪里',
  choose: '你的 AI 会问你。已经想好了的话，在这里选，上面的信会跟着改。',
  places: [
    {
      name: '这台电脑',
      note: '适合先看看',
      asks: '几乎什么都不用，可能要装几个免费的程序。',
      cost: '不花钱',
      prompt: '帮我把 Tupa 装在这台电脑上，照着 https://tupa.one/setup.md 做。',
      self: '电脑上的安装步骤',
      picture: '一台笔记本电脑，里面有一扇亮着灯的门',
    },
    {
      name: 'Cloudflare',
      note: '在哪儿都能连',
      asks: '给地址起个名字，用你自己的账号，账号要绑定付款方式。',
      cost: '它的免费套餐一般就够',
      prompt: '帮我把 Tupa 装在 Cloudflare 上，照着 https://tupa.one/setup.md 做。',
      self: 'Cloudflare 上的安装步骤',
      picture: '一朵云，里面有一扇亮着灯的门',
    },
    {
      name: '家里的 NAS',
      note: '所有东西都留在家里',
      asks: '怎么连到你的 NAS，出门时要不要用。',
      cost: '电费每月约 2 美元',
      prompt: '帮我把 Tupa 装在家里的 NAS 上，照着 https://tupa.one/setup.md 做。',
      self: 'NAS 上的安装步骤',
      picture: '一台存储设备，里面有一扇亮着灯的门',
    },
    {
      name: 'AWS',
      note: '刚做好，还没有实测',
      asks: '你自己的 AWS 账号，和一个你自己的域名。',
      cost: '每月付给 AWS 约 8 美元',
      prompt: '帮我把 Tupa 装在 AWS 上，照着 https://tupa.one/setup.md 做。',
      self: 'AWS 上的安装步骤',
      picture: '一台服务器，里面有一扇亮着灯的门',
    },
  ],
  asks: 'Tupa 放在哪里，以及那个地方需要的几件事。',
  steps: [
    { title: '寄出这封信', text: '贴进 Claude Code、Codex 或类似的 AI。' },
    { title: '回答几个问题', text: '' },
    { title: '看它动工', text: '它装好服务器，再检查一遍能不能用。' },
    { title: '搬进去', text: '第一个账号由你自己创建，钥匙只在你手里。' },
  ],
  self: ['想自己动手？照着', '做就行。'],
  byHand: '安装步骤',
  cost: '各家怎么收费，细账在这里',
};
export const INSTALL = { en, zh };

const ICONS = PLACES.map(({ icon }) => icon);

export const Install = ({ lang }: { lang: Lang }) => {
  const words = INSTALL[lang];
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useModel(canvas, still, { name: '__install' });
  // Nobody has to choose: the AI asks.
  const [at, setAt] = useState(-1);
  const place = words.places[at];
  return (
    <div className="wide install">
      <div className="tell">
        <div>
          <Headline as="h1" of={words.title} />
          <p className="t-lead">
            <Words of={words.lead} />
          </p>
          <Letter place={PLACES[at]?.icon}>{place?.prompt ?? words.prompt}</Letter>
          <p className="free">
            <Words of={words.free} />
          </p>
        </div>
        <canvas ref={canvas} role="img" aria-label={(place ?? words.places[0]!).picture} />
      </div>
      <section className="where">
        <header>
          <h2 className="t-heading">{words.label}</h2>
          <p>{words.choose}</p>
        </header>
        <Places
          of={words.places.map(({ name, note, cost }) => ({
            name,
            note,
            end: <small className="paid">{cost}</small>,
          }))}
          icons={ICONS}
          label={words.label}
          value={at}
          onChange={(next) => {
            setAt(next);
            count(`place:${PLACES[next]!.icon}`);
            model.show(PLACES[next]!.shape);
          }}
          {...model.near}
        />
      </section>
      <Steps
        of={words.steps.map((step) => ({ ...step, text: step.text || (place ?? words).asks }))}
      />
      <div className="by-hand">
        <p>
          {words.self[0]}
          <a href={docHref('install') + (PLACES[at]?.steps ?? '')}>{place?.self ?? words.byHand}</a>
          {words.self[1]}
        </p>
        <a href={docHref('cost')}>{words.cost}</a>
      </div>
    </div>
  );
};
