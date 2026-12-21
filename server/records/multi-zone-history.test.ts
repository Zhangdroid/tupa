import { expect, it } from 'vite-plus/test';
import type { Arg } from '../core/platform';
import { fixture } from '../runtime/test-installation';

it('reads explicit zones through the SDK and rejects concurrent edits before release', async () => {
  const { client, platform } = await fixture();
  const note = await client.create('tupa.note', { title: 'First', content: '' });
  const second = (await client.createZone('Plans')).id;
  client.credentials.zoneId = second;
  const task = await client.create('tupa.task', { title: 'Second' });
  const zoneIds = [second, note.zoneId];
  const page = await client.multiZoneHistory({ zoneIds, limit: 1 });
  const tail = await client.multiZoneHistory({ zoneIds, after: page.next! });
  expect([...page.items, ...tail.items].map((row) => row.source.recordId).sort()).toEqual(
    [note.id, task.id].sort(),
  );
  const all = platform.db.all.bind(platform.db);
  platform.db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (sql.includes('FROM page p')) {
      platform.db.all = all;
      await client.update(task.id, { title: 'Changed' });
    }
    return rows;
  };
  await expect(client.multiZoneHistory({ zoneIds })).rejects.toMatchObject({ status: 409 });
});
