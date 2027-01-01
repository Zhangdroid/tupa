import type { TupaClient } from '@tupa/sdk';

/** Everything the server knows of one record, the last change first. It hands it over page by page. */
export async function* historyOf(client: TupaClient, zoneId: string, id: string, pages = 40) {
  const seen = new Set<number>();
  for (let page = 0; page < pages; page++) {
    const { items } = await client.zoneHistory(zoneId, id, seen.size);
    const fresh = items.filter(({ seq }) => !seen.has(seq)).sort((a, b) => b.seq - a.seq);
    if (!fresh.length) return;
    for (const one of fresh) {
      seen.add(one.seq);
      yield one;
    }
  }
}
