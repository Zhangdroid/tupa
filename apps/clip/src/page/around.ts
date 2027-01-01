import { type Block, type Inline, passages, wordsOf } from './markdown';

// What stands around an article although it belongs to the site: buttons, menus, advertisements.
// Only the two ends of a text are looked at, and only short lines, so that no sentence is lost.

const buttons = new RegExp(
  `^(?:${[
    'print(?: this)?|e-?mail(?: this)?|recommend|tweet|share(?: this)?(?: (?:article|story|post|page))?|share on .{2,20}|facebook|twitter|linkedin|whatsapp|copy link|save|follow(?: us)?|subscribe(?: now)?|sign up|sign in|log ?in|menu|skip to (?:main )?content|advertisement|sponsored|view comments|\\d* ?comments?|leave a (?:comment|reply)|read more|more|loading\\W*',
    '分享(?:到.{0,8})?|收藏|点赞|赞|评论|转发|在看|举报|打印|关注|登录|注册|广告|返回顶部|阅读原文|扫码关注|复制链接|字号|\\d+ ?(?:条)?评论|阅读 ?\\d+|展开全文|分享|檢舉|列印|廣告|留言',
    'シェア|ツイート|コメント|広告|印刷|공유|댓글|인쇄|광고',
    'teilen|drucken|kommentare?|anzeige|partager|imprimer|commentaires?|\\d+ réactions?|publicité|compartir|imprimir|comentarios?|publicidad|compartilhar|comentários?',
  ].join('|')})$`,
  'i',
);
const asks = [
  /^(?:blog )?comments powered by\b/i,
  /^read or share this story\b/i,
  /^(?:subscribe to|sign up for|get) (?:the|our) .{0,60}\bnewsletter\b/i,
  /^(?:长按|扫描|扫一扫|扫码).{0,16}(?:二维码|关注)/,
  /^(?:点击|欢迎|请).{0,12}(?:关注我们|关注公众号|关注本公众号)/,
  /^(?:版权所有|未经授权|责任编辑|举报邮箱|[（(](?:完|本文完|全文完)[）)]$)/,
  /^(?:> ?)?关注.{0,12}(?:小红书|公众号|微博|抖音)/,
  /^(?:copyright\b|©|all rights reserved)/i,
];
const isRule = (text: string) => /^[_*\-–—=~·•.\s]{3,}$/.test(text);

const isLinks = (inline: readonly Inline[]) =>
  inline.some(({ kind }) => kind === 'link') &&
  inline.every((one) => one.kind === 'link' || !wordsOf([one]).trim());

const isRow = (line: readonly Inline[]) =>
  line.filter(({ kind }) => kind === 'link').length > 1 &&
  line.every((one) => one.kind === 'link' || /^[\s|·•]*$/.test(wordsOf([one])));

/** The entries of a menu: a few words each, and every one of them leads away. */
function isMenu(block: Block, isEnd = false) {
  if (block.kind !== 'list') return false;
  // “Contact | Imprint | Jobs”
  const rows = block.items.filter(
    ([first]) => first?.kind === 'paragraph' && isRow(first.children),
  );
  if (rows.length > block.items.length / 2) return true;
  // At the end it may be a list of sources.
  if (isEnd || block.items.length < 4) return false;
  return block.items.every(
    ([first, ...rest]) =>
      !rest.length &&
      first?.kind === 'paragraph' &&
      isLinks(first.children) &&
      wordsOf(first.children).length <= 24,
  );
}

function isAround(block: Block, isEnd: boolean): boolean {
  if (block.kind === 'rule') return true;
  if (block.kind === 'list')
    return passages([block]).every((line) => buttons.test(line.trim())) || isMenu(block, isEnd);
  if (block.kind !== 'paragraph' && block.kind !== 'heading') return false;
  const text = wordsOf(block.children).trim();
  if (buttons.test(text) || asks.some((ask) => ask.test(text))) return true;
  // A heading with nothing below it belongs to something that was left out.
  return isEnd && block.kind === 'heading';
}

/** “By Mia Berger, March 4” and not a sentence that begins with the same word. */
export const isSigned = (block: Block) => {
  if (block.kind !== 'paragraph') return false;
  const text = wordsOf(block.children).trim();
  return (
    /^(?:[Bb][Yy][ :]\s*\p{Lu}|作者[:：])/u.test(text) && /^.{4,80}(?<![.!?。！？:])$/.test(text)
  );
};
/** Says when a line only repeats who wrote the text and when. */
function isByline(block: Block, author: string) {
  if (block.kind !== 'paragraph') return false;
  if (isSigned(block)) return true;
  let text = wordsOf(block.children).trim();
  if (text.length > 80) return false;
  if (author) text = text.replace(author, '');
  const rest = text
    .replace(
      /\b(?:by|von|par|por|published|posted|updated|on|at|am|pm|[ECMP][SD]T|GMT|UTC)\b/gi,
      '',
    )
    .replace(/作者|编辑|来源|发布于|发表于|更新于|发布时间|时间/g, '')
    .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi, '')
    .replace(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/gi, '')
    .replace(/[\d\s年月日:：/.,|·•()+-]/g, '');
  return !rest;
}

const others =
  /^(?:next article|related(?: (?:articles?|stories|posts|items|content))?|more from .{2,40}|you (?:may|might) also like.*|read next|recommended.{0,20}|推荐阅读|相关阅读|相关文章|猜你喜欢|热门推荐)[:：]?$/i;
/** Where the last part begins, if it is short and only points to other texts. */
function endOf(blocks: readonly Block[]) {
  for (let at = blocks.length - 1; at > blocks.length / 2; at--) {
    const block = blocks[at]!;
    if (block.kind !== 'heading' || !others.test(wordsOf(block.children).trim())) continue;
    const rest = passages(blocks.slice(at)).join('').length;
    return rest > 600 || rest > passages(blocks).join('').length / 4 ? blocks.length : at;
  }
  return blocks.length;
}

/** The text without what stands before and after it. */
export function withoutAround(blocks: readonly Block[], title: string, author: string): Block[] {
  let kept = blocks.map((block): Block => {
    if (block.kind !== 'paragraph') return block;
    return isRule(wordsOf(block.children)) ? { kind: 'rule' } : block;
  });
  // Some pages say their title below a menu. Whatever stands above it is no part of the text.
  const at = kept
    .slice(0, 12)
    .findIndex(
      (block) => block.kind === 'heading' && wordsOf(block.children).trim() === title && title,
    );
  const above = kept.slice(0, Math.max(0, at));
  if (
    at >= 0 &&
    (above.every((block) => isMenu(block) || isAround(block, false)) ||
      passages(above).join('').length < 80)
  )
    kept = kept.slice(at + 1);
  // The face of the author beside the name.
  const end = endOf(kept);
  // The picture of the next article stands above its name.
  const isNext = end < kept.length && kept[end - 1]?.kind === 'picture';
  kept = kept
    .slice(0, isNext ? end - 1 : end)
    .filter((one) => one.kind !== 'picture' || !author || one.alt !== author);
  while (kept[0] && (isAround(kept[0], false) || isByline(kept[0], author))) kept = kept.slice(1);
  for (let last = kept.at(-1); last && isAround(last, true); last = kept.at(-1))
    kept = kept.slice(0, -1);
  // Many pictures below the last line, without a word, lead to other pages.
  const words = kept.findLastIndex(({ kind }) => kind !== 'picture' && kind !== 'rule');
  if (words >= 4 && kept.length - words > 4) kept = kept.slice(0, words + 1);
  return kept;
}
