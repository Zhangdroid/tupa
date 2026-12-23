import en from '@tupa/messages/assistant/en';
import zhHans from '@tupa/messages/assistant/zh-Hans';
import { recommended } from '../../../server/assistant/models';

/*
 * What the assistant says in the demo. No model is asked, because that would cost money and send a
 * visitor's words to someone. The answers were written in advance, and each one says so. The rest is
 * real: they reach the server as those of a model at home would, and they read and propose through
 * the same tools.
 */

export const answersAddress = 'http://localhost:11434';
export const answersModel = 'prewritten-answers';

/** A conversation in the form that all providers have in common. */
interface Message {
  role: 'user' | 'tool' | 'other';
  content: string;
  /** The tool that answered. */
  tool?: string;
}
interface Call {
  name: string;
  arguments: object;
}
type Say = (english: string, chinese: string) => string;
interface Moment {
  say: Say;
  /** What the person wrote. */
  question: string;
  /** The trip that is open, if one is. */
  open: string | undefined;
  today: string;
  /** What the tools answered so far, by name. */
  found: Map<string, unknown>;
}
/** Either the next tool to use, or the end of the answer. */
type Step = Call | string;

interface Plan {
  title: string;
  kind: string;
  day?: string;
  time?: string;
  place?: string;
  notes?: string;
}
interface Trip {
  trip: { id: string; title: string; startDay?: string; endDay?: string };
  plans: Plan[];
  expenses: { title: string; amount: string; currency: string }[];
}
interface Listed {
  id: string;
  title: string;
  startDay?: string;
  endDay?: string;
}

/** The trip that is open, or else the one that comes next. */
function theTrip({ open, today, found }: Moment): Step | Trip | undefined {
  const trip = found.get('get_trip') as Trip | undefined;
  if (trip) return trip;
  if (open) return { name: 'get_trip', arguments: { trip: open } };
  const list = found.get('list_trips') as { trips: Listed[] } | undefined;
  if (!list) return { name: 'list_trips', arguments: {} };
  const [next] = list.trips
    .filter(({ startDay, endDay }) => startDay && (endDay ?? startDay) >= today)
    .toSorted((a, b) => (a.startDay! < b.startDay! ? -1 : 1));
  return next && { name: 'get_trip', arguments: { trip: next.id } };
}
const isTrip = (value: Step | Trip): value is Trip => typeof value === 'object' && 'plans' in value;

const noTrip = ({ say }: Moment) =>
  say(
    'I found no trip with dates ahead of you. Ask me to plan one, and I will prepare it for you to look at.',
    '我没有找到接下来有日期的旅行。可以让我计划一次，我会先准备好给你看。',
  );

const day = (from: string, days: number) =>
  new Date(Date.parse(from) + days * 86_400_000).toISOString().slice(0, 10);

const scenes: [RegExp, (moment: Moment) => Step][] = [
  [
    /plan .*trip|trip to|计划.*旅行|计划.*旅程|去.*旅行/i,
    ({ say, today, found }) => {
      const start = day(today, 60 - ((new Date(today).getUTCDay() + 6) % 7));
      if (!found.has('propose_trip'))
        return {
          name: 'propose_trip',
          arguments: {
            title: say('Weekend in Copenhagen', '哥本哈根的周末'),
            destinations: [
              {
                name: say('Copenhagen', '哥本哈根'),
                detail: say('Denmark', '丹麦'),
                country: 'DK',
                timeZone: 'Europe/Copenhagen',
                latitude: 55.676,
                longitude: 12.568,
              },
            ],
            startDay: start,
            endDay: day(start, 2),
            timeZone: 'Europe/Copenhagen',
            currency: 'DKK',
            plans: [
              [0, '15:30', 'activity', say('Walk along Nyhavn', '沿新港散步'), 55.6798, 12.591],
              [
                0,
                '19:00',
                'meal',
                say('Dinner in Vesterbro', '在韦斯特布罗吃晚饭'),
                55.6687,
                12.5494,
              ],
              [1, '10:00', 'activity', say('Rent bikes', '租自行车'), 55.6735, 12.5647],
              [1, '14:00', 'activity', 'Louisiana Museum', 55.9696, 12.5432],
              [2, '10:30', 'activity', say('Climb the Round Tower', '登圆塔'), 55.6813, 12.5757],
            ].map(([after, time, kind, title, latitude, longitude]) => ({
              ...{ kind, title, time, latitude, longitude },
              day: day(start, after as number),
            })),
            ideas: [
              { kind: 'meal', title: say('Cardamom buns', '小豆蔻面包卷') },
              { kind: 'activity', title: say('Swim at Islands Brygge', '去布吕格岛游泳') },
            ],
          },
        };
      return say(
        'Here is a weekend in Copenhagen with five plans and two ideas. I assumed a Friday to Sunday about two months from now. Look through it and save it, or tell me what to change.',
        '这是哥本哈根的一个周末，有五项安排和两个想法。我按大约两个月后的周五到周日来排。你先看看，合适就保存，不合适就告诉我改哪里。',
      );
    },
  ],
  [
    /next|coming up|today|tomorrow|接下来|最近|今天|明天|安排/i,
    (moment) => {
      const { say, today } = moment;
      const trip = theTrip(moment);
      if (!trip) return noTrip(moment);
      if (!isTrip(trip)) return trip;
      const coming = trip.plans
        .filter((plan) => plan.day && plan.day >= today)
        .toSorted((a, b) => (`${a.day}${a.time ?? ''}` < `${b.day}${b.time ?? ''}` ? -1 : 1))
        .slice(0, 4)
        .map(
          ({ title, day: on, time, place }) =>
            `- ${on!.slice(5)}${time ? ` ${time}` : ''} · ${title}${place ? say(`, ${place}`, `，${place}`) : ''}`,
        );
      if (!coming.length)
        return say(
          `Nothing is planned any more in “${trip.trip.title}”.`,
          `「${trip.trip.title}」后面没有安排了。`,
        );
      return `${say(`This comes next in “${trip.trip.title}”:`, `「${trip.trip.title}」接下来是：`)}\n\n${coming.join('\n')}`;
    },
  ],
  [
    /spen[dt]|cost|money|花了|多少钱|花费|开销/i,
    (moment) => {
      const { say } = moment;
      const trip = theTrip(moment);
      if (!trip) return noTrip(moment);
      if (!isTrip(trip)) return trip;
      const sums = new Map<string, number>();
      for (const { amount, currency } of trip.expenses)
        sums.set(currency, (sums.get(currency) ?? 0) + Number(amount.replace(/[^\d.-]/g, '')));
      const total = [...sums].map(([currency, sum]) => `${sum.toLocaleString('en')} ${currency}`);
      const most = trip.expenses
        .toSorted((a, b) => Number(b.amount) - Number(a.amount))
        .slice(0, 3)
        .map(({ title, amount, currency }) => `- ${title}: ${amount} ${currency}`);
      if (!total.length)
        return say(
          `No expense is written down in “${trip.trip.title}” yet.`,
          `「${trip.trip.title}」还没有记过花费。`,
        );
      return `${say(
        `So far ${total.join(' and ')} in “${trip.trip.title}”. The largest:`,
        `「${trip.trip.title}」到现在一共 ${total.join('、')}。最大的几笔：`,
      )}\n\n${most.join('\n')}`;
    },
  ],
  [
    /keep in|what .*(have|store)|存了什么|有哪些|有什么/i,
    ({ say, found }) => {
      const library = found.get('describe_library') as
        | { types: { type: string; count: number }[] }
        | undefined;
      if (!library) return { name: 'describe_library', arguments: {} };
      const count = (...types: string[]) =>
        library.types
          .filter(({ type }) => types.includes(type.replace('tupa.', '')))
          .reduce((sum, { count: own }) => sum + own, 0);
      const all = library.types.reduce((sum, { count: own }) => sum + own, 0);
      if (!all) return say('Nothing yet. Everything here is new.', '还什么都没有，这里是全新的。');
      return say(
        `${all} things in all. Among them are ${count('trip')} trips, ${count('photo', 'video')} photos and videos, ${count('note')} notes, ${count('book')} books and ${count('file', 'document')} documents. Ask me about any of them, such as where the spare key is.`,
        `一共 ${all} 样东西，其中有 ${count('trip')} 次旅行、${count('photo', 'video')} 张照片和视频、${count('note')} 条笔记、${count('book')} 本书、${count('file', 'document')} 份文件。你可以问其中任何一样，比如备用钥匙放在哪里。`,
      );
    },
  ],
  [
    /where|find|search|key|when|which|哪|找|钥匙|什么时候/i,
    ({ say, question, found }) => {
      const result = found.get('search_memory') as
        | { items: { title: string; excerpt: string }[] }
        | undefined;
      if (!result)
        return { name: 'search_memory', arguments: { q: question.slice(0, 250), limit: 3 } };
      const [best] = result.items;
      if (!best)
        return say(
          'I looked through everything you keep and found nothing about that.',
          '我把你存的东西都找了一遍，没有找到相关的内容。',
        );
      return say(
        `This is the closest I found, in “${best.title}”: ${best.excerpt}`,
        `最接近的是「${best.title}」里的这一段：${best.excerpt}`,
      );
    },
  ],
];

function answer(messages: Message[]): Step {
  const at = messages.findLastIndex(({ role }) => role === 'user');
  const asked = messages[at]?.content ?? '';
  const question = asked.replace(/^<context>[\s\S]*?<\/context>\s*/, '');
  const chinese = /\p{Script=Han}/u.test(question);
  const say: Say = (en, zh) => (chinese ? zh : en);
  const found = new Map<string, unknown>();
  for (const { role, tool: name, content } of messages.slice(at + 1)) {
    if (role !== 'tool' || !name) continue;
    try {
      found.set(name, JSON.parse(content));
    } catch {
      found.set(name, undefined);
    }
  }
  const moment: Moment = {
    say,
    question,
    open: /\(tupa\.trip, id ([0-9a-f-]{36})\)/.exec(asked)?.[1],
    today: new Date().toISOString().slice(0, 10),
    found,
  };
  const scene = scenes.find(([words]) => words.test(question))?.[1];
  const { ideas } = (chinese ? zhHans : en).assistant;
  const questions = [...new Set([...Object.values(ideas.trip), ...Object.values(ideas.other)])].map(
    (idea) => `- ${idea}`,
  );
  const step = scene
    ? scene(moment)
    : say(
        `In this demo I only know a few answers. On your own server a real model answers here. Try one of these:\n\n${questions.join('\n')}`,
        `演示里我只会回答几个问题。在你自己的服务器上，这里是真正的模型。可以试试：\n\n${questions.join('\n')}`,
      );
  return typeof step === 'string'
    ? `${step}\n\n${say('(Example answer, written in advance.)', '（示例回答，是事先写好的。）')}`
    : step;
}

type Json = Record<string, unknown>;
interface Request {
  stream?: boolean;
  messages?: Json[];
  input?: Json[];
  /** Each kind of provider has its own name for an answer that has to be JSON. */
  format?: unknown;
  output_config?: { format?: unknown };
  response_format?: unknown;
}
/** The form of one kind of provider: how it hears the conversation, and how it says the next step. */
interface Form {
  hear: (request: Request) => Message[];
  /** Calls are named after their tool, so that its answer says which one it was. */
  say: (step: Step) => object[];
  line: (value: object) => string;
}
const plain = (message: Json): Message => ({
  role: message.role === 'user' ? 'user' : 'other',
  content: String(message.content),
});
const pieces = (text: string) => text.split(/(?<=[\s，。：、])/);
const event = (value: object) => `data: ${JSON.stringify(value)}\n\n`;

const home: Form = {
  hear: ({ messages = [] }) =>
    messages.map((message) =>
      message.role === 'tool'
        ? { role: 'tool', content: String(message.content), tool: String(message.tool_name) }
        : plain(message),
    ),
  say: (step) => [
    ...(typeof step === 'string'
      ? pieces(step).map((content) => ({ message: { content } }))
      : [{ message: { tool_calls: [{ function: step }] } }]),
    { done: true, done_reason: 'stop' },
  ],
  line: (value) => `${JSON.stringify(value)}\n`,
};
const anthropic: Form = {
  hear: ({ messages = [] }) =>
    messages.flatMap((message) =>
      Array.isArray(message.content) && message.role === 'user'
        ? (message.content as Json[]).map((block): Message => ({
            role: 'tool',
            content: String(block.content),
            tool: String(block.tool_use_id),
          }))
        : [plain(message)],
    ),
  say: (step) => {
    const isText = typeof step === 'string';
    const block = isText
      ? { type: 'text', text: '' }
      : { type: 'tool_use', id: step.name, name: step.name, input: step.arguments };
    return [
      { type: 'content_block_start', index: 0, content_block: block },
      ...(isText ? pieces(step) : []).map((text) => ({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text },
      })),
      { type: 'message_delta', delta: { stop_reason: isText ? 'end_turn' : 'tool_use' } },
      { type: 'message_stop' },
    ];
  },
  line: event,
};
const openai: Form = {
  hear: ({ input = [] }) =>
    input.map((item) =>
      item.type === 'function_call_output'
        ? { role: 'tool', content: String(item.output), tool: String(item.call_id) }
        : plain(item),
    ),
  say: (step) => {
    const isText = typeof step === 'string';
    const item = isText
      ? { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: step }] }
      : {
          type: 'function_call',
          call_id: step.name,
          name: step.name,
          arguments: JSON.stringify(step.arguments),
        };
    return [
      ...(isText ? pieces(step) : []).map((delta) => ({
        type: 'response.output_text.delta',
        delta,
      })),
      { type: 'response.output_item.done', item },
      { type: 'response.completed' },
    ];
  },
  line: event,
};

/**
 * Stands in for every provider, so that each of them can be chosen. Any key will do. `pace` is how
 * long it takes over a word, in milliseconds.
 */
export const modelAt =
  (pace: number): typeof fetch =>
  async (input, init) => {
    const { hostname, pathname } = new URL(input instanceof Request ? input.url : input);
    const provider = (['anthropic', 'openai', 'deepseek'] as const).find((name) =>
      hostname.includes(name),
    );
    if (pathname === '/api/tags') return Response.json({ models: [{ name: answersModel }] });
    if (pathname.endsWith('/models')) {
      const names = provider ? Object.values(recommended[provider]).flat() : [answersModel];
      return Response.json({ data: [...new Set(names)].map((id) => ({ id })) });
    }
    const form = provider === 'openai' ? openai : provider ? anthropic : home;
    const request = JSON.parse(String(init?.body ?? '{}')) as Request;
    // Reading a line into a form needs a real model. This one finds nothing in it, so the rules of
    // the app count.
    if (request.response_format)
      return new Response(
        event({ choices: [{ delta: { content: '{}' }, finish_reason: 'stop' }] }) +
          'data: [DONE]\n\n',
      );
    const isForm = request.format || request.output_config?.format;
    const step = isForm ? '{}' : answer(form.hear(request));
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        async start(controller) {
          try {
            for (const value of form.say(step)) {
              await new Promise((done) =>
                setTimeout(done, typeof step === 'string' ? pace : pace * 12),
              );
              init?.signal?.throwIfAborted();
              controller.enqueue(encoder.encode(form.line(value)));
            }
            controller.close();
          } catch (error) {
            controller.error(error);
          }
        },
      }),
    );
  };

/** A provider that does not know the key any more. */
export const refusingModel: typeof fetch = async () =>
  Response.json({ error: 'invalid key' }, { status: 401 });
