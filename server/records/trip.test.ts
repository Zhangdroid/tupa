import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vite-plus/test';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { readTrip, tripBalances } from '@tupa/sdk/trip';
import { equalShares } from '@tupa/schemas/finance';
import { fixture } from '../runtime/test-installation';

it('reads the full trip before and after sync, separating trip spend from settlement and FX', async () => {
  const { platform, client } = await fixture();
  const db = new DatabaseSync(':memory:');
  try {
    const { scope, replica, record } = OfflineReplica.newZone(
      sqliteDriver(db),
      {
        origin: platform.origin,
        accountId: (await client.account()).id,
      },
      client,
      'Trip',
      {
        type: 'tupa.trip',
        payload: { title: 'Pacific', tripV1: { currency: 'JPY', budgetMinor: 11000 } },
      },
    );
    const members = ['A', 'B', 'C', 'D'].map(
      (name) => replica.create('tupa.participant', { name }).id,
    );
    const purchase = {
      day: '2027-03-12',
      currency: 'JPY',
      payer: members[0]!,
      totalMinor: 12000,
      shares: equalShares(12000, members),
    };
    const dinner = replica.create('tupa.purchase', { purchase });
    const repayment = {
      day: purchase.day,
      currency: 'JPY',
      purchaseId: dinner.id,
      from: members[1]!,
      to: members[0]!,
      minor: 3000,
    };
    replica.create('tupa.repayment', { repayment });
    replica.create('tupa.purchase', {
      purchase: {
        ...purchase,
        totalMinor: 500,
        currency: 'USD',
        shares: equalShares(500, members),
      },
    });
    replica.create('tupa.booking', { title: 'Open date' });
    replica.create('tupa.event', {
      title: 'Lunch',
      start: '2027-03-13T13:00:00-08:00',
      itineraryV1: { kind: 'meal', timeZone: 'America/Los_Angeles' },
    });
    replica.create('tupa.booking', {
      title: 'Flight',
      start: '2027-03-13T00:30:00+09:00',
      end: '2027-03-12T18:30:00-08:00',
      itineraryV1: { kind: 'flight', timeZone: 'Asia/Tokyo', endTimeZone: 'America/Los_Angeles' },
    });
    for (let i = 0; i < 105; i++) replica.create('tupa.task', { title: 'Pack ' + i });
    const removed = replica.create('tupa.task', { title: 'Removed' });
    replica.delete(removed.id);
    const snapshot = readTrip(replica);
    expect(snapshot.tasks).toHaveLength(105);
    expect(snapshot.participants).toHaveLength(4);
    expect(snapshot.unscheduled.map((r) => r.payload.title)).toEqual(['Open date']);
    expect(snapshot.stops.map((stop) => stop.record.payload.title)).toEqual(['Flight', 'Lunch']);
    expect(snapshot.stops[0]).toMatchObject({ day: '2027-03-13', endDay: '2027-03-12' });
    const { totals, budget } = tripBalances(snapshot);
    expect(budget).toEqual({
      currency: 'JPY',
      spentMinor: 12000n,
      limitMinor: 11000n,
      remainingMinor: -1000n,
      excludedCurrencies: ['USD'],
    });
    expect(totals.get('JPY')?.members.get(members[0]!)?.receivableMinor).toBe(6000n);
    expect(snapshot.pending).toBeGreaterThan(100);
    await replica.sync();
    const reopened = new OfflineReplica(sqliteDriver(db), scope, client);
    expect(readTrip(reopened).pending).toBe(0);
    expect(tripBalances(readTrip(reopened))).toEqual({ totals, budget });
    const second = reopened.create('tupa.trip', { title: 'Duplicate' });
    expect(() => readTrip(reopened)).toThrow('ambiguous_trip');
    reopened.delete(second.id);
    reopened.create('tupa.repayment', { repayment });
    expect(readTrip(reopened).header.id).toBe(record.id);
    expect(() => tripBalances(readTrip(reopened))).toThrow('inconsistent_repayments');
    reopened.delete(record.id);
    expect(() => readTrip(reopened)).toThrow('trip_not_found');
  } finally {
    db.close();
  }
});
