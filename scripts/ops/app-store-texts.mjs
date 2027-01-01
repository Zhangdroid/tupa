const LIMITS = {
  subtitle: 30,
  promotionalText: 170,
  keywords: 100,
  whatsNew: 4000,
  description: 4000,
};
const HEADINGS = {
  Subtitle: 'subtitle',
  'Promotional text': 'promotionalText',
  Keywords: 'keywords',
  "What's new": 'whatsNew',
  Description: 'description',
};
/** Reads one language of the store page. Throws when a part is missing or too long for the store. */
export function parseTexts(markdown) {
  const texts = {};
  for (const part of markdown.split(/^## /m).slice(1)) {
    const end = part.indexOf('\n');
    const key = HEADINGS[part.slice(0, end).trim()];
    if (!key) throw Error(`Unknown heading: ${part.slice(0, end)}`);
    if (Object.hasOwn(texts, key)) throw Error('Duplicate heading: ' + key);
    texts[key] = end < 0 ? '' : part.slice(end).trim();
  }
  for (const [key, limit] of Object.entries(LIMITS)) {
    // The first version of an app has nothing new.
    if (!texts[key] && key === 'whatsNew') continue;
    if (!texts[key]) throw Error(`${key} is missing`);
    const length = [...texts[key]].length;
    if (length > limit) throw Error(`${key} has ${length} characters, the store takes ${limit}`);
  }
  return texts;
}

/** The folder of pictures for a language of the store: `en-US` is `en`, `zh-Hans` stays. */
export const pictureLanguage = (locale) =>
  locale.startsWith('zh-') ? locale : locale.split('-')[0];
