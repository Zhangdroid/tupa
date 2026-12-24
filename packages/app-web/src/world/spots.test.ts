import { expect, it, vi } from 'vite-plus/test';
import { distance } from './distance';
import { findSpot, sameName } from './spots';

const tokyo = { latitude: 35.68, longitude: 139.69 };
const zoo = { name: 'Ueno Zoo', latitude: 35.716, longitude: 139.771 };

it('takes a place near the destination', async () => {
  const search = vi.fn(async () => [
    { name: 'Ueno Zoo', latitude: 40, longitude: -80 },
    { name: 'A search without a position' },
    zoo,
  ]);
  expect(await findSpot(search, { id: 'a', name: 'Ueno Zoo' }, [tokyo])).toEqual({
    latitude: zoo.latitude,
    longitude: zoo.longitude,
  });
});

it('tries the address, and the next destination', async () => {
  const search = vi.fn(async (q: string, near: { latitude: number }) =>
    q.startsWith('9-83') && near.latitude === tokyo.latitude ? [zoo] : [],
  );
  const wanted = { id: 'a', name: 'The zoo', address: '9-83 Uenokoen' };
  const found = await findSpot(search, wanted, [{ latitude: 35.01, longitude: 135.77 }, tokyo]);
  expect(found?.latitude).toBe(zoo.latitude);
});

it('says so when nothing fits', async () => {
  const deli = async () => [{ ...zoo, name: 'Lunch Box Deli' }];
  expect(await findSpot(deli, { id: 'a', name: 'Lunch', loose: true }, [tokyo])).toBeNull();
  // Without a destination the name alone could be anywhere.
  expect(await findSpot(deli, { id: 'a', name: 'Lunch Box Deli' }, [])).toBeNull();
});

it('compares names and distances', () => {
  expect(sameName('Ueno Park', 'Ueno Park, Tokyo')).toBe(true);
  expect(sameName('故宫博物院', '故宫博物院')).toBe(true);
  expect(sameName('Rest', 'Restaurant')).toBe(false);
  expect(sameName('Sleep in', 'Sleep Inn Tokyo')).toBe(false);
  expect(sameName('Café de Flore', 'Cafe de Flore, Paris')).toBe(true);
  expect(sameName('东京国立博物馆', '东京国立博物馆本馆')).toBe(true);
  expect(distance(tokyo, { latitude: 35.01, longitude: 135.77 })).toBeCloseTo(364, -1);
});
