import { webAddress } from '../page/markdown';

/** What advertisers and mail programs hang on an address. The page is the same without it. */
const trackers =
  /^(?:utm_\w+|fbclid|gclid|dclid|msclkid|yclid|igshid|mc_[ce]id|_hs(?:enc|mi)|mkt_tok|vero_id|ref_src|spm|share_(?:token|source|medium|from)|scene|clicktime|enterid|sessionid|from_source)$/i;

/** The address as it is kept. Nothing when it is not one of the web. */
export function cleanAddress(value: string): string | undefined {
  const address = webAddress(value.trim());
  if (!address) return undefined;
  const url = new URL(address);
  // A password does not belong into a list.
  if (!url.hostname.includes('.') || url.username || url.password) return undefined;
  const names = [...url.searchParams.keys()];
  // Writing the others again could change how a site reads them, so that is only done when needed.
  if (names.some((name) => trackers.test(name)))
    for (const name of names) if (trackers.test(name)) url.searchParams.delete(name);
  // “#:~:text=” leads to a passage. “#!/page” is the page itself on some old sites.
  if (!url.hash.startsWith('#!')) url.hash = '';
  return url.href;
}

/** Two addresses with the same key show the same page. */
export function keyOf(address: string) {
  if (!URL.canParse(address)) return address;
  const { hostname, pathname, search, hash } = new URL(address);
  return `${hostname.replace(/^(?:www|m|mobile|amp)\./, '')}${pathname.replace(/\/+$/, '')}${search}${hash}`;
}

/** A name for a page that has not told its own, from the end of its address. */
export function nameOf(address: string): string {
  const { hostname, pathname } = new URL(address);
  const host = hostname.replace(/^www\./, '');
  let end = pathname.split('/').findLast(Boolean) ?? '';
  try {
    end = decodeURIComponent(end);
  } catch {
    // Some sites write their addresses in another way.
  }
  const words = end
    .replace(/\.(?:html?|php|aspx?|pdf)$/i, '')
    .replace(/[-_+\s]+/g, ' ')
    .trim();
  // Long numbers and keys say nothing to a person.
  if (!words || words.length > 120 || /^[\da-f]{16,}$|^\S{25,}$/i.test(words)) return host;
  if (!/\p{L}{2}/u.test(words)) return `${host} ${words}`;
  return words[0]!.toUpperCase() + words.slice(1);
}

/**
 * Every address in a file that another app has written: its bookmarks as HTML, or a table. An address
 * in a table ends at the comma, unless it stands in quotes.
 */
export function addressesInFile(text: string, name: string) {
  if (/\.html?$/i.test(name))
    // The pages are links. The pictures beside them are not.
    return addressesIn(
      [...text.matchAll(/<a\s[^>]*?href\s*=\s*["']([^"']+)["']/gi)]
        .map(([, address]) => address!.replaceAll('&amp;', '&'))
        .join('\n'),
    );
  if (/\.csv$/i.test(name))
    return addressesIn(text.replace(/("[^"]*")|,/g, (_, quoted?: string) => quoted ?? '\n'));
  return addressesIn(text);
}

/** Every address in a text, once each and in its order. A lone “example.com/walk” counts too. */
export function addressesIn(text: string): string[] {
  const trimmed = text.trim();
  const isBare = /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(?:[/?#]\S*)?$/u.test(trimmed);
  const found = isBare
    ? [`https://${trimmed}`]
    : [...text.matchAll(/https?:\/\/[^\s<>"'`，。；！？、（）「」『』《》【】“”]+/gi)].map(
        ([one]) => {
          // What ends the sentence is not part of the address. A bracket is when it was opened there.
          let end = one.replace(/[.,;:!?*\]}]+$/, '');
          while (end.endsWith(')') && end.split('(').length < end.split(')').length)
            end = end.slice(0, -1).replace(/[.,;:!?]+$/, '');
          return end;
        },
      );
  const seen = new Set<string>();
  return found.flatMap((one) => {
    const address = cleanAddress(one);
    if (!address || seen.has(keyOf(address))) return [];
    seen.add(keyOf(address));
    return [address];
  });
}
