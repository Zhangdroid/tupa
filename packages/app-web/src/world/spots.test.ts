import { expect, it, vi } from 'vite-plus/test';
import { distance, findSpot, sameName } from './spots';

const sanDiego = { latitude: 32.72, longitude: -117.16 };
const zoo = { name: 'San Diego Zoo', latitude: 32.735, longitude: -117.149 };

it('takes a place near the destination', async () => {
  const search = vi.fn(async () => [
    { name: 'San Diego Zoo', latitude: 40, longitude: -80 },
    { name: 'A search without a position' },
    zoo,
  ]);
  expect(await findSpot(search, { id: 'a', name: 'San Diego Zoo' }, [sanDiego])).toEqual({
    latitude: zoo.latitude,
    longitude: zoo.longitude,
  });
});

it('tries the address, and the next destination', async () => {
  const search = vi.fn(async (q: string, near: { latitude: number }) =>
    q.startsWith('2920') && near.latitude === sanDiego.latitude ? [zoo] : [],
  );
  const wanted = { id: 'a', name: 'The zoo', address: '2920 Zoo Dr' };
  const found = await findSpot(search, wanted, [{ latitude: 34, longitude: -118.2 }, sanDiego]);
  expect(found?.latitude).toBe(zoo.latitude);
});

it('says so when nothing fits', async () => {
  const deli = async () => [{ ...zoo, name: 'Lunch Box Deli' }];
  expect(await findSpot(deli, { id: 'a', name: 'Lunch', loose: true }, [sanDiego])).toBeNull();
  // Without a destination the name alone could be anywhere.
  expect(await findSpot(deli, { id: 'a', name: 'Lunch Box Deli' }, [])).toBeNull();
});

it('compares names and distances', () => {
  expect(sameName('Balboa Park', 'Balboa Park, San Diego')).toBe(true);
  expect(sameName('故宫博物院', '故宫博物院')).toBe(true);
  expect(sameName('Rest', 'Restaurant')).toBe(false);
  expect(distance(sanDiego, { latitude: 34.05, longitude: -118.24 })).toBeCloseTo(179, -1);
});
