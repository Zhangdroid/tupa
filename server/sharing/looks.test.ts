import { TupaClient } from '@tupa/sdk';
import { expect, it } from 'vite-plus/test';
import { digest, id } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { bringLooks } from './looks';

const jpeg = (size = 4000, last = 1) => {
  const data = new Uint8Array(size).map((_, index) => index % 251);
  data.set([0xff, 0xd8, 0xff, 0xe0]);
  data[size - 1] = last;
  return data.buffer;
};
const password = 'only a disposable fixture';

/** Dana shares a trip with Ken. Nobody but the server brings any look along. */
async function trip() {
  const { client: dana, platform, transport } = await fixture();
  const within = ({ credentials: { accessToken } }: TupaClient, zoneId: string) =>
    new TupaClient(platform.origin, { accessToken, zoneId }, transport);
  const ken = new TupaClient(platform.origin, undefined, transport);
  await ken.register('ken@example.test', password, { name: 'Ken' });
  const [danaId, kenId] = await Promise.all([dana, ken].map(async (c) => (await c.account()).id));
  const plan = async (title: string) => {
    const zone = (await dana.createZone(title)).id;
    const owner = within(dana, zone);
    const header = await owner.create('tupa.trip', { title });
    const me = await owner.create('tupa.participant', { name: 'Me' });
    const friend = await owner.create('tupa.participant', { name: 'Ken', emoji: '🐸' });
    return { zone, owner, header, me, friend };
  };
  const join = async ({ zone, header }: Awaited<ReturnType<typeof plan>>, role = 'edit') => {
    const { link } = await dana.invite(zone, {
      label: 'Kyoto',
      app: 'trip',
      recordId: header.id,
      role: role as 'edit',
    });
    await ken.join(link.split('#')[1]!);
    return within(ken, zone);
  };
  const look = async (at: TupaClient, { id }: { id: string }) => {
    const { payload } = await at.get(id);
    return payload.assetId ?? payload.emoji;
  };
  return { dana, ken, danaId: danaId!, kenId: kenId!, platform, within, plan, join, look };
}

it('brings a change in the settings into every trip, without an app of the person', async () => {
  const { ken, kenId, plan, join, look } = await trip();
  const [kyoto, nara] = [await plan('Kyoto'), await plan('Nara')];
  for (const place of [kyoto, nara]) {
    const there = await join(place);
    await there.update(place.friend.id, { member: kenId });
  }
  // Nobody chose anything for the account yet, so the face from Dana stays.
  expect(await look(kyoto.owner, kyoto.friend)).toBe('🐸');
  await ken.changeSettings({ face: '🦋' });
  for (const { owner, friend } of [kyoto, nara]) expect(await look(owner, friend)).toBe('🦋');
  await ken.setAccountPhoto(jpeg());
  await ken.changeSettings({ face: null });
  const photo = await digest(jpeg());
  for (const { owner, friend } of [kyoto, nara]) {
    expect(await look(owner, friend)).toBe(photo);
    expect((await owner.get(friend.id)).payload.emoji).toBeUndefined();
    expect(new Uint8Array(await owner.download(photo))).toEqual(new Uint8Array(jpeg()));
  }
  await ken.removeAccountPhoto();
  expect(await look(kyoto.owner, kyoto.friend)).toMatch(/^\p{Emoji}/u);
});

it('brings a change in one trip into the settings and the other trips', async () => {
  const { dana, danaId, plan, look } = await trip();
  const [kyoto, nara] = [await plan('Kyoto'), await plan('Nara')];
  await kyoto.owner.update(kyoto.me.id, { member: danaId, name: 'Dana' });
  await dana.changeSettings({ face: '🌸' });
  await kyoto.owner.update(kyoto.me.id, { emoji: '🦊' });
  expect((await dana.settings()).face).toBe('🦊');
  // In a trip that nobody else has joined, the first one is the person themselves.
  expect(await look(nara.owner, nara.me)).toBe('🦊');
  const photo = await digest(jpeg());
  await nara.owner.upload(photo, jpeg());
  await nara.owner.push([
    { id: nara.me.id, op: id(), patch: { assetId: photo }, unset: ['emoji'] },
  ]);
  expect((await dana.settings()).face).toBeUndefined();
  expect((await dana.account()).photo).toBe(photo.slice(0, 32));
  expect(await look(kyoto.owner, kyoto.me)).toBe(photo);
  await dana.changeSettings({ face: '🐻' });
  expect(await look(kyoto.owner, kyoto.me)).toBe('🐻');
  expect(await look(nara.owner, nara.friend)).toBe('🐸');
});

it('takes the look of the account over what a friend had given them before they joined', async () => {
  const { ken, kenId, plan, join, look } = await trip();
  await ken.changeSettings({ face: '🐨' });
  const kyoto = await plan('Kyoto');
  const there = await join(kyoto);
  await there.update(kyoto.friend.id, { member: kenId });
  expect(await look(kyoto.owner, kyoto.friend)).toBe('🐨');
  await ken.changeSettings({ face: '🌈' });
  expect(await look(kyoto.owner, kyoto.friend)).toBe('🌈');
});

it('never lets someone else change an account, nor writes where the person may not', async () => {
  const { ken, kenId, plan, join, look } = await trip();
  const [kyoto, nara, seen] = [await plan('Kyoto'), await plan('Nara'), await plan('Seen')];
  await (await join(kyoto)).update(kyoto.friend.id, { member: kenId });
  await ken.changeSettings({ face: '🐨' });
  await kyoto.owner.update(kyoto.friend.id, { emoji: '🐸' });
  expect((await ken.settings()).face).toBe('🐨');
  expect(await look(kyoto.owner, kyoto.friend)).toBe('🐸');
  // Ken never joined the one and may only look at the other.
  await join(seen, 'view');
  for (const { owner, friend } of [nara, seen]) await owner.update(friend.id, { member: kenId });
  await ken.changeSettings({ face: '🌈' });
  expect(await look(kyoto.owner, kyoto.friend)).toBe('🌈');
  expect(await look(nara.owner, nara.friend)).toBe('🐸');
  expect(await look(seen.owner, seen.friend)).toBe('🐸');
});

it('repairs what was out of step before, a few trips at a time', async () => {
  const { ken, kenId, platform, plan, join, look } = await trip();
  const places = [await plan('Kyoto'), await plan('Nara'), await plan('Uji')];
  for (const place of places)
    await (await join(place)).update(place.friend.id, { member: kenId, emoji: '🐧' });
  await ken.changeSettings({ face: '🦋' });
  // As an update finds it: trips with the look from the day of joining, and nobody told about it.
  for (const { friend, zone } of places)
    await platform.db.run(
      `UPDATE records SET op=op||'-old',doc=json_set(doc,'$.payload.emoji','🐧',
       '$.clocks."p:emoji"',json_extract(doc,'$.clocks."p:member"')) WHERE zone=? AND id=?`,
      zone,
      friend.id,
    );
  const looks = () => Promise.all(places.map(({ owner, friend }) => look(owner, friend)));
  expect(await looks()).toEqual(['🐧', '🐧', '🐧']);
  expect(await bringLooks(platform, 2)).toBe(2);
  expect((await looks()).filter((face) => face === '🦋')).toHaveLength(2);
  await bringLooks(platform, 2);
  expect(await looks()).toEqual(['🦋', '🦋', '🦋']);
  while (await bringLooks(platform, 2));
  expect(await platform.db.all('SELECT user FROM user_looks WHERE turn<>done')).toEqual([]);
});

it('leaves with the account', async () => {
  const { ken, platform } = await trip();
  await ken.changeSettings({ face: '🦋' });
  await ken.setAccountPhoto(jpeg());
  await platform.db.run("DELETE FROM users WHERE email='ken@example.test'");
  expect(await platform.db.all('SELECT count(*) AS n FROM user_looks')).toEqual([{ n: 0 }]);
});
