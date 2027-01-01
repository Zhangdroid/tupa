/*
 * The shapes of photos whose records don't say them, such as those from an import. They are learned
 * when a photo is first seen, and the wall leaves the right room for it from the next visit on.
 */
const key = 'tupa.photos.shapes';
const most = 5000;
let known: Record<string, number> | undefined;
/** As they were when the page opened. */
let before: Record<string, number> | undefined;

function read() {
  if (known) return known;
  try {
    known = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, number>;
  } catch {
    known = {};
  }
  before = { ...known };
  return known;
}
const short = (assetId: string) => assetId.slice(0, 12);

export function knownRatio(assetId: string): number | undefined {
  read();
  return before![short(assetId)];
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function rememberRatio(assetId: string, ratio: number) {
  const all = read();
  if (all[short(assetId)]) return;
  all[short(assetId)] = Math.round(ratio * 100) / 100;
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      const last = Object.entries(all).slice(-most);
      localStorage.setItem(key, JSON.stringify(Object.fromEntries(last)));
    } catch {
      // Without storage the next visit learns them again.
    }
  }, 500);
}
