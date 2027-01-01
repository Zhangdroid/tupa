import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vite-plus/test';
import { articleOf, decode, minutesOf } from './article';
import { type Block, passages, pictures, read, write } from './markdown';

const parse = (html: string) => parseHTML(html).document as unknown as Document;
const filler = (count: number) =>
  Array.from(
    { length: count },
    (_, index) =>
      `<p>The ferry number ${index} leaves the harbour early, and nobody on board minds the fog that lies over the water, because the coffee is warm.</p>`,
  ).join('');
const page = (body: string, head = '') =>
  parse(
    `<!doctype html><html lang="en"><head><title>Slow boats | The Harbour</title>${head}</head><body><nav><a href="/">Home</a><a href="/about">About</a></nav><article><h1>Slow boats</h1>${body}${filler(6)}</article><footer>All rights reserved</footer></body></html>`,
  );
const url = 'https://www.example.com/boats/slow';
const markdownOf = (body: string, head = '') => write(articleOf(page(body, head), url).blocks);

describe('Markdown', () => {
  const blocks: Block[] = [
    { kind: 'heading', level: 2, children: [{ kind: 'text', text: 'What 2 * 3_4 is' }] },
    {
      kind: 'paragraph',
      children: [
        { kind: 'text', text: '1. It is [not] a `list`, ' },
        { kind: 'strong', children: [{ kind: 'text', text: '重要' }] },
        { kind: 'text', text: '的 ' },
        {
          kind: 'em',
          children: [
            { kind: 'text', text: 'a ' },
            { kind: 'strong', children: [{ kind: 'text', text: 'b' }] },
          ],
        },
        { kind: 'text', text: ' and ' },
        {
          kind: 'link',
          href: 'https://example.com/a%28b%29?c=1',
          children: [
            { kind: 'strong', children: [{ kind: 'em', children: [{ kind: 'text', text: 'c' }] }] },
          ],
        },
        { kind: 'break' },
        { kind: 'text', text: '# no heading <b>' },
        { kind: 'code', text: 'a`b' },
      ],
    },
    {
      kind: 'list',
      ordered: true,
      start: 3,
      items: [
        [{ kind: 'paragraph', children: [{ kind: 'text', text: 'one' }] }],
        [
          { kind: 'paragraph', children: [{ kind: 'text', text: 'two' }] },
          {
            kind: 'list',
            ordered: false,
            start: 1,
            items: [[{ kind: 'paragraph', children: [{ kind: 'text', text: 'inner' }] }]],
          },
          { kind: 'code', language: 'js', text: 'if (a) {\n  b();\n\n}' },
        ],
      ],
    },
    {
      kind: 'quote',
      children: [
        { kind: 'paragraph', children: [{ kind: 'text', text: 'A line.' }] },
        { kind: 'paragraph', children: [{ kind: 'text', text: '- and another' }] },
      ],
    },
    {
      kind: 'picture',
      src: 'https://example.com/a.jpg',
      alt: 'A [boat]',
      caption: [{ kind: 'text', text: 'In the fog' }],
    },
    { kind: 'rule' },
    {
      kind: 'table',
      head: [[{ kind: 'text', text: 'Boat' }], [{ kind: 'text', text: 'Time' }]],
      rows: [[[{ kind: 'text', text: 'A|B' }], []]],
    },
    { kind: 'code', language: '', text: '```\nfence\n```' },
  ];
  it('reads what it wrote', () => {
    expect(read(write(blocks))).toEqual(blocks);
  });
  it('opens nothing but the web', () => {
    const text = read('[a](javascript:alert) ![b](data:image/png;base64,x) [c](https://c.example)');
    expect(JSON.stringify(text)).not.toMatch(/javascript|data:/);
    expect(read('<script>alert(1)</script>')).toEqual([
      { kind: 'paragraph', children: [{ kind: 'text', text: '<script>alert(1)</script>' }] },
    ]);
  });
  it('comes to an end with signs that nobody closed', () => {
    for (const text of [
      '**a',
      '*a **b',
      '[a',
      '`a',
      '[a](b',
      '***',
      '**a *b** c*',
      '\\',
      '![',
      '> ',
    ])
      expect(() => read(text)).not.toThrow();
    const many = '*[**_`'.repeat(400);
    const start = Date.now();
    read(many);
    expect(Date.now() - start).toBeLessThan(2000);
  });
  it('keeps the words of every line', () => {
    // Whatever the signs are, the text that a person sees is there again.
    const words = [
      '*',
      '**',
      '_x_',
      '`',
      'a',
      ' ',
      '[',
      ']',
      '(b)',
      '\\',
      '#',
      '- ',
      '1. ',
      '<',
      '重',
    ];
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647);
    for (let round = 0; round < 400; round++) {
      const text = `a${Array.from({ length: 9 }, () => words[next() % words.length]).join('')}a`;
      const [block] = read(write([{ kind: 'paragraph', children: [{ kind: 'text', text }] }]));
      expect(passages([block!]).join('')).toBe(text.replace(/\s+/g, ' '));
    }
  });
});

describe('an article', () => {
  it('is what is left without the page around it', () => {
    const found = articleOf(
      page(
        '',
        `<meta property="og:title" content="Slow boats | The Harbour"><meta property="og:site_name" content="The Harbour">
         <meta name="author" content="By Mia Berger"><meta property="article:published_time" content="2026-03-04T08:00:00Z">
         <meta property="og:image" content="/fog.jpg"><meta name="description" content="Why nobody hurries.">`,
      ),
      url,
    );
    expect(found).toMatchObject({
      ...{
        title: 'Slow boats',
        site: 'The Harbour',
        author: 'Mia Berger',
        published: '2026-03-04',
      },
      ...{
        language: 'en',
        excerpt: 'Why nobody hurries.',
        cover: 'https://www.example.com/fog.jpg',
      },
    });
    const text = passages(found.blocks).join('\n');
    expect(text).toContain('The ferry number 3');
    expect(text).not.toMatch(/About|rights reserved|Slow boats/);
    expect(found.letters).toBe(passages(found.blocks).join('').length);
  });
  it('keeps headings, links, lists, code, quotes and tables', () => {
    const text = markdownOf(
      `<h2>By <strong>night</strong></h2><p>See <a href="/map">the <b>map </b></a>and <i>go</i>.</p><p>First of all, sit down.<br><br>Then wait, for as long as it takes, because nobody hurries here.</p>
       <ul><li>Tea<ul><li>green</li></ul></li><li><p>Bread</p></li></ul>
       <pre class="language-js"><code>let a = 1;<br>  a++;</code></pre>
       <blockquote><p>Slowly.</p></blockquote>
       <table><tr><th>Boat</th><th>Time</th></tr><tr><td>One</td><td>9:00</td></tr></table>`,
    );
    expect(text).toContain('## By night');
    expect(text).toContain('See [the **map**](https://www.example.com/map) and *go*.');
    expect(text).toContain('- Tea\n\n  - green\n- Bread');
    expect(text).toContain('```js\nlet a = 1;\n  a++;\n```');
    expect(text).toContain('> Slowly.');
    expect(text).toContain('| Boat | Time |\n| --- | --- |\n| One | 9:00 |');
  });
  it('finds pictures that wait for a script, and leaves out dots', () => {
    const { blocks } = articleOf(
      page(
        `<figure><img src="data:image/gif;base64,R0" data-src="//cdn.example.com/a.jpg"><figcaption>In the <em>fog</em></figcaption></figure>
         <p><img src="b.jpg" srcset="b-400.jpg 400w, b-1200.jpg 1200w, b-4000.jpg 4000w"></p><img src="/dot.gif" width="1" height="1">`,
      ),
      url,
    );
    expect(pictures(blocks)).toEqual([
      'https://cdn.example.com/a.jpg',
      'https://www.example.com/boats/b-1200.jpg',
    ]);
    expect(passages(blocks)).toContain('In the fog');
  });
  it('is empty for a page without one', () => {
    const { blocks, title, minutes } = articleOf(
      parse('<title>Map</title><div id="map"></div><p>Loading</p>'),
      url,
    );
    expect({ blocks, title, minutes }).toEqual({ blocks: [], title: 'Map', minutes: 0 });
  });
  it('leaves out the menu above and the buttons below', () => {
    const menu = ['Home', 'Tech', 'Sport', 'Video'].map(
      (name) => `<li><a href="/${name}">${name}</a></li>`,
    );
    const { blocks } = articleOf(
      parse(
        `<html><head><title>Slow boats</title></head><body><article><ul>${menu.join('')}</ul><p>Menu</p><h2>Slow boats</h2>
         <p>By Mia Berger, March 4, 2026</p>${filler(6)}<p>* * *</p><p>Share this article</p>
         <ul><li>Print</li><li>Email</li></ul><h4>More from us</h4></article></body></html>`,
      ),
      url,
    );
    const lines = passages(blocks);
    expect(lines[0]).toMatch(/^The ferry number 0/);
    expect(lines.at(-1)).toMatch(/^The ferry number 5/);
    expect(blocks.at(-1)?.kind).toBe('paragraph');
  });
  it('keeps short lines that are part of the text', () => {
    const text = markdownOf('<p>More than that.</p><h2>Print</h2><p>Paper stays.</p><p>Save</p>');
    expect(text).toMatch(/More than that\.[^]*## Print[^]*Save/);
    expect(
      markdownOf('<ul><li><a href="/a">A book</a></li><li><a href="/b">Another</a></li></ul>'),
    ).toContain('A book');
  });
  it.each([
    ['Mia Berger on June 29, 2014 08:08 pm 76 Comments', 'Mia Berger', '2014-06-29'],
    ['By: Mia Berger August 18, 2010 3:21 PM PDT Print', 'Mia Berger', '2010-08-18'],
    ['作者：林小雨 2026年3月4日 08:00', '林小雨', '2026-03-04'],
    ['Bill Byron', 'Bill Byron', ''],
    ['Authors', '', ''],
    ['example.com', '', ''],
  ])('reads who wrote it and when in “%s”', (line, author, published) => {
    const found = articleOf(page('', `<meta name="author" content="${line}">`), url);
    expect(found).toMatchObject({ author, published });
  });
  it('reads the day in the address', () => {
    expect(articleOf(page(''), 'https://example.com/2026/03/04/boats').published).toBe(
      '2026-03-04',
    );
    expect(articleOf(page(''), 'https://example.com/20269/boats').published).toBe('');
  });
  it.each([
    ['慢船-港口日记', '港口日记', '慢船'],
    ['慢船_生活_港口日记', '港口日记', '慢船'],
    ['The Harbour | Slow boats at sea', 'The Harbour', 'Slow boats at sea'],
    ['How to live in real-time', 'Time', 'How to live in real-time'],
  ])('takes the site out of “%s”', (title, site, short) => {
    const html = `<html><head><title>${title}</title><meta property="og:site_name" content="${site}"></head><body><article>${filler(6)}</article></body></html>`;
    expect(articleOf(parse(html), url).title).toBe(short);
  });
  it('keeps code without the numbers of its lines', () => {
    const text = markdownOf(
      `<figure class="highlight js"><table><tr><td class="gutter"><pre>1<br>2</pre></td><td class="code"><pre>let a;<br>a = 1;</pre></td></tr></table></figure>
       <pre><code>one();</code><code>two();</code></pre>`,
    );
    expect(text).toContain('let a;\na = 1;');
    expect(text).toContain('one();\ntwo();');
    expect(text).not.toContain('1\n2');
  });
  it('keeps formulas and small faces in their line', () => {
    const text = markdownOf(
      `<p>So <span class="katex"><math><annotation encoding="application/x-tex">a^2</annotation></math><span>a2</span></span> is <span data-tex="b_1">b</span>, fine <img class="wp-emoji" alt="🙂" src="/x.png"> for everyone on board today.</p>`,
    );
    expect(text).toContain('So `a^2` is `b_1`, fine 🙂 for everyone');
  });
  it('takes Wikipedia without its tools', () => {
    const text = markdownOf(
      `<table class="infobox"><tr><td><img src="/ship.jpg"></td></tr><tr><th>Length</th><td>90 m</td></tr></table>
       <h2>History<span class="mw-editsection">[<a href="/edit">edit</a>]</span></h2><p>It sank slowly<sup class="reference"><a href="#n1">[1]</a></sup>, as all of them do in the end.</p>`,
    );
    expect(text).toContain('/ship.jpg');
    expect(text).toContain('## History\n');
    expect(text).toContain('slowly, as');
    expect(text).not.toContain('90 m');
  });
  it('believes a site that names the element with its text', () => {
    const lead =
      'Nobody hurries on the ferry, and that is the whole idea of it, says the captain, who has crossed this water for thirty years.';
    const links = Array.from(
      { length: 7 },
      (_, at) =>
        `<p><a href="/${at}">Another long story about the sea, part ${at}, with fog</a> and a line about it, so that it looks like a text.</p>`,
    );
    const found = articleOf(
      parse(
        `<html><head><title>Slow boats - The Harbour</title><meta name="description" content="${lead}"></head><body>
         <h1>Slow boats</h1><div><p>${lead}</p><div class="entry-content">${filler(8)}</div><div>${links.join('')}</div></div></body></html>`,
      ),
      url,
    );
    const text = passages(found.blocks).join('\n');
    expect(text).toContain('The ferry number 7');
    expect(text).toContain(lead);
    expect(text).not.toContain('Another long story');
    expect(found.site).toBe('The Harbour');
  });
  it('ends before the next article', () => {
    const html = `<html><head><title>Slow boats</title></head><body><article>${filler(8)}<img src="/next.jpg"><h2>Next article</h2><p>Fast boats</p></article></body></html>`;
    const { blocks } = articleOf(parse(html), url);
    expect(passages(blocks)).toHaveLength(8);
    expect(pictures(blocks)).toEqual([]);
  });
  it('finds the text of a page that a script builds', () => {
    const said = JSON.stringify({
      '@graph': [
        {
          '@type': 'NewsArticle',
          headline: 'Slow boats',
          datePublished: '2026-03-04T08:00:00Z',
          articleBody: Array(9)
            .fill('The ferry leaves early, and nobody on board minds the fog over the water.')
            .join('\n'),
        },
      ],
    });
    const found = articleOf(
      parse(
        `<html><head><script type="application/ld+json">${said}</script></head><body><div id="app"></div></body></html>`,
      ),
      url,
    );
    expect(found).toMatchObject({ title: 'Slow boats', published: '2026-03-04' });
    expect(found.blocks).toHaveLength(9);
  });
  it('reads a page of WeChat', () => {
    const body = '<p>雾里的渡船总是慢一点，船上的人也不着急，咖啡还是热的。</p>'.repeat(12);
    const found = articleOf(
      parse(
        `<html><head><meta property="og:title" content="慢船"><meta property="og:site_name" content="微信公众平台"></head>
         <body><div id="page-content"><h1>慢船</h1><a id="js_name"> 港口日记 </a>
         <div id="js_content" style="visibility: hidden; opacity: 0;">${body}<section><img data-src="https://mmbiz.qpic.cn/a?wx_fmt=png"></section></div></div><script>var ct = "1772578800";</script></body></html>`,
      ),
      'https://mp.weixin.qq.com/s/abc',
    );
    expect(found).toMatchObject({ site: '港口日记', published: '2026-03-04' });
    expect(passages(found.blocks).join('')).toContain('雾里的渡船');
    expect(pictures(found.blocks)).toEqual(['https://mmbiz.qpic.cn/a?wx_fmt=png']);
  });
});

it('reads old ways of writing', () => {
  const gbk = new Uint8Array([0xc2, 0xfd, 0xb4, 0xac]);
  expect(decode(gbk.buffer, 'text/html; charset=GBK')).toBe('慢船');
  const head = new TextEncoder().encode('<meta charset="gb2312">');
  expect(decode(new Uint8Array([...head, ...gbk]).buffer, 'text/html')).toContain('慢船');
  expect(decode(new TextEncoder().encode('慢船').buffer)).toBe('慢船');
  expect(decode(new TextEncoder().encode('ok').buffer, 'text/html; charset=nonsense')).toBe('ok');
});
it('tells how long it takes in every language', () => {
  expect(minutesOf('word '.repeat(690))).toBe(3);
  expect(minutesOf('字'.repeat(2000))).toBe(5);
  expect(minutesOf('Hi')).toBe(1);
});
