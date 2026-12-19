// A trip that is only partly planned, as an assistant would send it after a
// chat: a few fixed days, and ideas without a day yet. Then receipts it read
// from photos. Shared by tests in this package and in apps/mcp.

export const sanDiegoTrip = {
  title: 'San Diego with the kids',
  destination: 'San Diego',
  start: '2027-02-12',
  end: '2027-02-16',
  tz: 'America/Los_Angeles',
  currency: 'usd',
  travelers: [{ name: 'Sam' }, { name: 'Riley' }, { name: 'Noa' }],
  days: [
    {
      date: '2027-02-12',
      title: 'Arrive',
      items: [
        {
          kind: 'flight',
          title: 'Seattle to San Diego',
          start: '09:15',
          end: '11:59',
          carrier: 'Alaska',
          number: 'AS 1290',
          from: { code: 'SEA' },
          to: { code: 'SAN' },
          status: 'booked',
          confirmation: 'HJQ8LM',
        },
        {
          kind: 'lodging',
          title: 'Hotel del Coronado',
          start: '16:00',
          end: '2027-02-16T11:00',
          place: { name: 'Hotel del Coronado', address: '1500 Orange Ave, Coronado, CA 92118' },
          status: 'booked',
          confirmation: '88213-HDC',
        },
        { kind: 'activity', title: 'Coronado Beach', timeOfDay: 'evening', status: 'planned' },
      ],
    },
    {
      date: '2027-02-14',
      items: [
        {
          kind: 'activity',
          title: 'San Diego Zoo',
          timeOfDay: 'morning',
          durationMinutes: 300,
          status: 'maybe',
          place: { name: 'San Diego Zoo', address: '2920 Zoo Dr, San Diego, CA 92101' },
        },
      ],
    },
  ],
  ideas: [
    {
      kind: 'activity',
      title: 'Whale watching 🐋',
      timeOfDay: 'morning',
      durationMinutes: 210,
      notes: 'Gray whale season runs December to April. Book a morning boat; it is calmer.',
      provider: 'Flagship Cruises',
    },
    { kind: 'activity', title: 'Balboa Park museums', durationMinutes: 180 },
    { kind: 'restaurant', title: 'Fish tacos at Oscar’s Mexican Seafood', partySize: 3 },
    { kind: 'note', title: 'Tide pools at Cabrillo need a low tide; check the table.' },
  ],
};

export const sanDiegoReceipts = {
  trip: { title: 'San Diego with the kids' },
  expenses: [
    {
      title: 'Dinner at Hodad’s',
      merchant: 'Hodad’s',
      amount: 86.4,
      currency: 'usd',
      date: '2027-02-12',
      time: '19:42',
      category: 'food',
      paidBy: 'Sam',
      split: [{ name: 'Sam' }, { name: 'Riley' }],
      lineItems: [
        { name: 'Double cheeseburger', amount: 18.5, quantity: 2 },
        { name: 'Onion rings', amount: 9.75 },
        { name: 'Kids burger', amount: 11.25 },
        { name: 'Shakes', amount: 15.0, quantity: 2 },
      ],
      tax: 5.4,
      tip: 12.5,
    },
    {
      title: 'Zoo tickets',
      merchant: 'San Diego Zoo',
      amount: 207,
      currency: 'USD',
      date: '2027-02-14',
      category: 'activities',
      paidBy: 'Riley',
      split: [
        { name: 'Sam', amount: 69 },
        { name: 'Riley', amount: 138 },
      ],
    },
    {
      title: '7-Eleven snacks',
      amount: 12.37,
      currency: 'USD',
      date: '2027-02-13',
      category: 'groceries',
      paidBy: 'Noa',
    },
  ],
};
