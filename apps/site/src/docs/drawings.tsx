import { Icon, type IconName } from '@tupa/controls';
import type { ReactNode } from 'react';
import type { Lang } from '../content';
import cabinet from '../models/cabinet.webp';
import cloud from '../models/cloud.webp';
import computer from '../models/house.webp';
import letter from '../models/letter.webp';
import nas from '../models/nas.webp';
import padlock from '../models/padlock.webp';
import phone from '../models/phone.webp';
import rack from '../models/server.webp';
import suitcase from '../models/suitcase.webp';
import { ChatGPT, Claude } from '../sections/Logos';
import type { Picture } from './markdown';
import { Shot } from './Shot';

/*
 * The drawings of the docs. They are made of the things that stand on the home page, so a server
 * looks the same wherever it is meant. A path of dots is a way that something takes.
 */

const MODELS = { computer, nas, cloud, phone, letter, cabinet, padlock, suitcase, rack };
export type ModelName = keyof typeof MODELS;
export const Model = ({ name }: { name: ModelName }) => (
  <img src={MODELS[name]} alt="" loading="lazy" />
);
type Said = Record<Lang, string>;
/** A thing of the house, or an icon for something small. */
type Look = { model: keyof typeof MODELS } | { icon: IconName } | { logos: true };
type Stop = Look & { name: Said; note?: Said };
/** What goes along the path to the next thing. */
type Way = [Stop, ...(Said | Stop)[]];

const Thing = ({ of }: { of: Look }) => {
  if ('model' in of) return <img src={MODELS[of.model]} alt="" loading="lazy" />;
  if ('icon' in of) return <Icon name={of.icon} />;
  return (
    <span className="logos">
      <Claude />
      <ChatGPT />
    </span>
  );
};

const isStop = (part: Said | Stop): part is Stop => 'name' in part;
const WaysOf = ({ of, lang }: { of: Way[]; lang: Lang }) =>
  of.map((way, i) => (
    <div className="way" key={i}>
      {way.map((part, at) =>
        isStop(part) ? (
          <div className="stop" key={at}>
            <Thing of={part} />
            <b>{part.name[lang]}</b>
            {part.note && <small>{part.note[lang]}</small>}
          </div>
        ) : (
          <span className="going" key={at}>
            {part[lang]}
          </span>
        ),
      )}
    </div>
  ));

const said = (en: string, zh: string): Said => ({ en, zh });
const you = said('Your devices', '你的设备');
const home = said('Your server', '你的服务器');
const assistants: Stop = { logos: true, name: said('Claude, ChatGPT', 'Claude、ChatGPT') };

const WAYS: Record<string, Way[]> = {
  /** What Tupa is. */
  home: [
    [
      { model: 'phone', name: you, note: said('Trip and the other apps', 'Trip 和其他应用') },
      said('in sync', '同步'),
      { model: 'nas', name: home, note: said('Everything you keep', '你存的一切都在这里') },
      said('only if you allow it', '你允许才行'),
      { ...assistants, name: said('Your AI', '你的 AI') },
    ],
  ],
  outside: [
    [
      { model: 'phone', name: said('Your phone', '你的手机') },
      said('Tailscale, private', 'Tailscale，私有'),
      { model: 'nas', name: said('Server at home', '家里的服务器') },
    ],
    [
      assistants,
      said('public address', '公开地址'),
      { model: 'cloud', name: said('Cloudflare', 'Cloudflare') },
    ],
  ],
  pair: [
    [
      { model: 'computer', name: said('Show the code', '电脑上显示二维码') },
      said('scan', '扫一下'),
      { model: 'phone', name: said('Signed in', '手机已登录') },
    ],
  ],
  offline: [
    [
      {
        model: 'phone',
        name: said('No connection', '没有网络'),
        note: said('Keeps your changes', '改动先存在这里'),
      },
      said('back online', '联网后'),
      { model: 'nas', name: home, note: said('Gets all of them', '一条不少地收到') },
    ],
  ],
  ask: [
    [
      { ...assistants, note: said('Asks for something', '想看一样东西') },
      said('knocks', '敲门'),
      {
        model: 'padlock',
        name: said('You decide', '你来决定'),
        note: said('Nothing is open at first', '一开始全都锁着'),
      },
      said('only that', '只有这些'),
      { model: 'cabinet', name: said('Your data', '你的数据') },
    ],
  ],
  connector: [
    [
      { ...assistants, note: said('You plan a trip', '聊好一次旅行') },
      said('makes a link', '生成链接'),
      {
        model: 'letter',
        name: said('One link', '一个链接'),
        note: said('Nothing is saved yet', '还没有保存'),
      },
      said('you look and save', '你看过再存'),
      { model: 'suitcase', name: said('Trip', 'Trip') },
    ],
  ],
  invite: [
    [
      { model: 'suitcase', name: said('One trip', '一次旅行') },
      said('one link', '一个链接'),
      {
        model: 'letter',
        name: said('Your friends', '你的朋友'),
        note: said('See this trip only', '只看得到这次旅行'),
      },
    ],
  ],
  question: [
    [
      { model: 'phone', name: said('Your question', '你的问题') },
      said('via your server', '经过你的服务器'),
      {
        icon: 'cloud',
        name: said('Claude, OpenAI, DeepSeek', 'Claude、OpenAI、DeepSeek'),
        note: said('Gets it, with what it needs to answer', '收到问题和回答所需的内容'),
      },
    ],
    [
      { model: 'phone', name: said('Your question', '你的问题') },
      said('stays at home', '不出家门'),
      {
        model: 'computer',
        name: said('Your own model', '你自己的模型'),
        note: said('Nobody else gets it', '别人都收不到'),
      },
    ],
  ],
  copies: [
    [
      {
        model: 'cabinet',
        name: said('One person', '一个人'),
        note: said('Trips, photos, files', '行程、照片、文件'),
      },
      said('Save', '保存'),
      {
        model: 'suitcase',
        name: said('Your own copy', '自己的一份'),
        note: said('A ZIP file to keep or to move', 'ZIP 文件，留存或搬家'),
      },
    ],
    [
      {
        model: 'nas',
        name: said('The whole server', '整台服务器'),
        note: said('Everyone, with their accounts', '所有人，连同账号'),
      },
      said('Back up', '备份'),
      {
        model: 'rack',
        name: said('Another disk', '另一块硬盘'),
        note: said('For the day one breaks', '硬盘坏了也不怕'),
      },
    ],
  ],
  move: [
    [
      { model: 'nas', name: said('The old place', '旧的地方') },
      said('one ZIP file', '一个 ZIP'),
      { model: 'suitcase', name: said('Your things', '你的东西') },
      said('unpack', '放进去'),
      { model: 'cloud', name: said('The new place', '新的地方') },
    ],
  ],
  localhost: [
    [
      {
        model: 'phone',
        name: said('localhost', 'localhost'),
        note: said('Looks for a server on the phone itself', '手机只会在自己身上找'),
      },
      said('needs a real address', '要一个真正的地址'),
      { model: 'computer', name: home },
    ],
  ],
};

const PLACES = [
  {
    model: 'computer',
    to: 'computer',
    name: said('Your computer', '自己的电脑'),
    good: said('Just to try it', '先试一试'),
    reach: said('Only that computer', '只有这台电脑能用'),
    icon: 'computer',
  },
  {
    model: 'nas',
    to: 'nas',
    name: said('A NAS at home', '家里的 NAS'),
    good: said('A home for good', '长期住下'),
    reach: said('Your phone too, with Tailscale', '加上 Tailscale，手机也能用'),
    icon: 'phone',
  },
  {
    model: 'cloud',
    to: 'cloudflare',
    name: said('Cloudflare', 'Cloudflare'),
    good: said('No machine to look after', '不用管机器'),
    reach: said('Your phone and your AI, anywhere', '手机和 AI，在哪里都能连'),
    icon: 'cloud',
  },
] as const;

const Places = ({ lang }: { lang: Lang }) => (
  <ul className="lots">
    {PLACES.map(({ model, to, name, good, reach, icon }) => (
      <li key={to}>
        <a href={`#${to}`}>
          <Thing of={{ model }} />
          <b>{name[lang]}</b>
          <span>{good[lang]}</span>
          <small>
            <Icon name={icon} />
            {reach[lang]}
          </small>
        </a>
      </li>
    ))}
  </ul>
);

const TALK: { me?: true; words: Said; choices?: Said[] }[] = [
  {
    me: true,
    words: said(
      'Set up Tupa for me. Follow https://tupa.one/setup.md',
      '帮我安装 Tupa，按 https://tupa.one/setup.md 的说明来做',
    ),
  },
  {
    words: said('Where should it live?', '想让它住在哪里？'),
    choices: [
      said('This computer', '这台电脑'),
      said('NAS', 'NAS'),
      said('Cloudflare', 'Cloudflare'),
    ],
  },
  { me: true, words: said('This computer.', '这台电脑。') },
  {
    words: said('Here is my plan. Shall I start?', '这是我的计划，可以开始吗？'),
  },
  { me: true, words: said('Yes.', '可以。') },
  {
    words: said(
      'Done. Open this link to create your account.',
      '装好了。打开这个链接，创建你的账号。',
    ),
  },
];
const Talk = ({ lang }: { lang: Lang }) => (
  <ol className="talking">
    {TALK.map(({ me, words, choices }, i) => (
      <li key={i} data-me={me}>
        <p>{words[lang]}</p>
        {choices && (
          <p className="choices">
            {choices.map((choice) => (
              <span key={choice.en}>{choice[lang]}</span>
            ))}
          </p>
        )}
      </li>
    ))}
  </ol>
);

/** The parts of Tupa, one on the other like the floors of a house. */
const FLOORS: { name: Said; icons: [IconName, Said][] }[] = [
  {
    name: said('Apps', '应用'),
    icons: [
      ['suitcase', said('Trip', 'Trip')],
      ['idea', said('Your own', '你自己的')],
      ['assistant', said('Assistants', '助手')],
    ],
  },
  {
    name: said('Server', '服务器'),
    icons: [
      ['key', said('Sign-in', '登录')],
      ['arch', said('Records and sync', '记录和同步')],
      ['search', said('Search', '搜索')],
    ],
  },
  {
    name: said('Choose each', '各选一种'),
    icons: [
      ['notebook', said('Database', '数据库')],
      ['photo', said('Files', '文件')],
      ['chip', said('AI model', 'AI 模型')],
    ],
  },
];
const Floors = ({ lang }: { lang: Lang }) => (
  <ol className="floors">
    {FLOORS.map(({ name, icons }) => (
      <li key={name.en}>
        <b>{name[lang]}</b>
        {icons.map(([icon, words]) => (
          <span key={icon}>
            <Icon name={icon} />
            {words[lang]}
          </span>
        ))}
      </li>
    ))}
  </ol>
);

/** What someone gets, at the top of the docs. */
const FRONT = {
  en: ['The start page of a server', 'A trip to Kyoto on a phone'],
  zh: ['服务器的首页', '手机上的京都行程'],
};
const Front = ({ lang }: { lang: Lang }) => (
  <div className="front">
    <Shot name="home" alt={FRONT[lang][0]!} lang={lang} />
    <Shot name="trip-start" alt={FRONT[lang][1]!} lang={lang} />
    <img src={suitcase} alt="" />
  </div>
);

const SCENES: Record<string, (props: { lang: Lang }) => ReactNode> = {
  front: Front,
  places: Places,
  talk: Talk,
  floors: Floors,
};
export const DRAWINGS = [...Object.keys(WAYS), ...Object.keys(SCENES)];

/** `alt` says in words what the drawing shows. A drawing with words of its own needs no more. */
export const Drawing = ({ name, alt, lang }: Picture & { lang: Lang }) => {
  const Scene = SCENES[name];
  const ways = WAYS[name];
  if (!Scene && !ways) throw Error(`There is no drawing ${name}.`);
  return (
    <figure className="drawn" data-draw={name} aria-label={alt || undefined}>
      {Scene ? <Scene lang={lang} /> : <WaysOf of={ways!} lang={lang} />}
    </figure>
  );
};
