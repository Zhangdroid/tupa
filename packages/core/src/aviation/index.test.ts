import { describe, expect, it } from 'vite-plus/test';

import {
  airlineByCode,
  airlineName,
  airportByCode,
  allAirlines,
  allAirports,
  formatFlightNumber,
  parseFlightNumber,
  searchAirlines,
  searchAirports,
} from './index';

const codes = (list: { iata: string }[]) => list.map((item) => item.iata);

describe('airlineByCode', () => {
  it.each([
    ['AS', 'Alaska Airlines'],
    ['F9', 'Frontier Airlines'],
    ['UA', 'United Airlines'],
    ['NH', 'All Nippon Airways'],
    ['CA', 'Air China'],
    ['MU', 'China Eastern Airlines'],
    ['CX', 'Cathay Pacific'],
    ['9C', 'Spring Airlines'],
    ['3K', 'Jetstar Asia Airways'],
    ['B6', 'JetBlue Airways'],
    ['WN', 'Southwest Airlines'],
    ['DL', 'Delta Air Lines'],
    ['LH', 'Lufthansa'],
    ['BA', 'British Airways'],
  ])('knows %s is %s', (code, name) => {
    expect(airlineByCode(code)?.name).toBe(name);
  });

  it('ignores case and surrounding space', () => {
    expect(airlineByCode(' ua ')?.icao).toBe('UAL');
    expect(airlineByCode('9c')?.name).toBe('Spring Airlines');
  });

  it('accepts ICAO designators', () => {
    expect(airlineByCode('UAL')?.iata).toBe('UA');
    expect(airlineByCode('ana')?.iata).toBe('NH');
    expect(airlineByCode('CQH')?.iata).toBe('9C');
  });

  it('returns nothing for unknown or malformed codes', () => {
    expect(airlineByCode('')).toBeUndefined();
    expect(airlineByCode('U')).toBeUndefined();
    expect(airlineByCode('UNITED')).toBeUndefined();
    expect(airlineByCode('Q9Q')).toBeUndefined();
  });
});

describe('airlineName', () => {
  const nh = airlineByCode('NH')!;
  const ca = airlineByCode('CA')!;

  it('localizes', () => {
    expect(airlineName(nh, 'ja')).toBe('全日本空輸');
    expect(airlineName(ca, 'zh-Hans')).toBe('中国国际航空');
    expect(airlineName(ca, 'zh-Hant')).toBe('中國國際航空');
  });

  it('resolves regional and script tags', () => {
    expect(airlineName(ca, 'zh-CN')).toBe('中国国际航空');
    expect(airlineName(ca, 'zh-TW')).toBe('中國國際航空');
    expect(airlineName(ca, 'zh-Hant-HK')).toBe('中國國際航空');
    expect(airlineName(nh, 'ja-JP')).toBe('全日本空輸');
    expect(airlineName(nh, 'ja_JP')).toBe('全日本空輸');
  });

  it('falls back to English', () => {
    expect(airlineName(nh, 'en-US')).toBe('All Nippon Airways');
    expect(airlineName(nh, 'pt-BR')).toBe('All Nippon Airways');
    expect(airlineName(airlineByCode('LH')!, 'de')).toBe('Lufthansa');
  });
});

describe('searchAirlines', () => {
  it('puts the exact code first', () => {
    expect(searchAirlines('as', 'en')[0]?.iata).toBe('AS');
    expect(searchAirlines('F9', 'en')[0]?.iata).toBe('F9');
    expect(searchAirlines('ANA', 'en')[0]?.iata).toBe('NH');
  });

  it('then code prefixes', () => {
    const results = searchAirlines('9', 'en', 8);
    expect(results).toHaveLength(8);
    for (const airline of results) expect(airline.iata.startsWith('9')).toBe(true);
  });

  it('matches name prefixes before words inside names', () => {
    const results = codes(searchAirlines('alaska', 'en'));
    expect(results[0]).toBe('AS');
    const china = codes(searchAirlines('china', 'en', 20));
    expect(china).toEqual(expect.arrayContaining(['MU', 'CZ', 'CI']));
    // "China Eastern" starts with the query; "Air China" only has it as a word.
    expect(china.indexOf('MU')).toBeLessThan(china.indexOf('CA'));
  });

  it('ignores case and diacritics', () => {
    expect(codes(searchAirlines('LUFTHANSA', 'en'))).toContain('LH');
    expect(codes(searchAirlines('jetblue', 'en'))).toContain('B6');
  });

  it('finds localized names', () => {
    expect(searchAirlines('全日本', 'ja')[0]?.iata).toBe('NH');
    expect(searchAirlines('春秋', 'zh-Hans')[0]?.iata).toBe('9C');
    expect(codes(searchAirlines('东方', 'zh-Hans'))).toContain('MU');
    expect(codes(searchAirlines('국제항공', 'ko'))).toContain('CA');
  });

  it('finds names in other languages too', () => {
    expect(codes(searchAirlines('国泰', 'en'))).toContain('CX');
  });

  it('respects the limit and empty queries', () => {
    expect(searchAirlines('air', 'en', 3)).toHaveLength(3);
    expect(searchAirlines('air', 'en')).toHaveLength(8);
    expect(searchAirlines('', 'en')).toEqual([]);
    expect(searchAirlines('  ', 'en')).toEqual([]);
  });
});

describe('airportByCode', () => {
  it('finds by IATA and ICAO, ignoring case', () => {
    expect(airportByCode('sfo')).toMatchObject({
      iata: 'SFO',
      icao: 'KSFO',
      city: 'San Francisco',
      country: 'US',
      tz: 'America/Los_Angeles',
    });
    expect(airportByCode('RJTT')?.iata).toBe('HND');
    expect(airportByCode('NRT')?.tz).toBe('Asia/Tokyo');
    expect(airportByCode('PVG')?.tz).toBe('Asia/Shanghai');
    expect(airportByCode('LHR')?.tz).toBe('Europe/London');
  });

  it('shows the city without the district', () => {
    expect(airportByCode('CDG')?.city).toBe('Paris');
    expect(airportByCode('PVG')?.city).toBe('Shanghai');
  });

  it('returns nothing for unknown codes', () => {
    expect(airportByCode('')).toBeUndefined();
    expect(airportByCode('SF')).toBeUndefined();
    expect(airportByCode('ZZZZZ')).toBeUndefined();
  });
});

describe('searchAirports', () => {
  it('puts the exact code first', () => {
    expect(searchAirports('SFO')[0]?.iata).toBe('SFO');
    expect(searchAirports('lhr')[0]?.iata).toBe('LHR');
    expect(searchAirports('KJFK')[0]?.iata).toBe('JFK');
  });

  it('matches city prefixes', () => {
    expect(searchAirports('san fr')[0]?.iata).toBe('SFO');
    expect(codes(searchAirports('osaka'))).toEqual(expect.arrayContaining(['KIX', 'ITM']));
    expect(codes(searchAirports('london'))).toEqual(expect.arrayContaining(['LHR', 'LGW']));
  });

  it('ranks large airports above small ones', () => {
    const tokyo = codes(searchAirports('tok', 20));
    expect(tokyo).toEqual(expect.arrayContaining(['HND', 'NRT']));
    const small = allAirports()
      .filter((airport) => tokyo.includes(airport.iata))
      .filter((airport) => ['OOK', 'TKJ'].includes(airport.iata));
    expect(small.length).toBeGreaterThan(0);
    for (const airport of small) {
      expect(tokyo.indexOf(airport.iata)).toBeGreaterThan(tokyo.indexOf('HND'));
      expect(tokyo.indexOf(airport.iata)).toBeGreaterThan(tokyo.indexOf('NRT'));
    }
  });

  it('matches words in the airport name', () => {
    expect(codes(searchAirports('heathrow'))).toContain('LHR');
    expect(codes(searchAirports('kennedy'))).toContain('JFK');
    expect(codes(searchAirports('narita'))).toContain('NRT');
  });

  it('ignores diacritics', () => {
    expect(codes(searchAirports('zurich'))).toContain('ZRH');
    expect(codes(searchAirports('urumqi'))).toContain('URC');
  });

  it('finds local names', () => {
    expect(codes(searchAirports('羽田'))).toContain('HND');
    expect(codes(searchAirports('北京'))).toContain('PEK');
  });

  it('finds nothing for a city without an airport', () => {
    expect(codes(searchAirports('kyoto'))).toEqual([]);
  });

  it('respects the limit and empty queries', () => {
    expect(searchAirports('san', 3)).toHaveLength(3);
    expect(searchAirports('')).toEqual([]);
  });
});

describe('parseFlightNumber', () => {
  it.each([
    ['UA837', 'UA', '837'],
    ['ua 837', 'UA', '837'],
    ['UA0837', 'UA', '837'],
    ['UA-837', 'UA', '837'],
    ['9C8899', '9C', '8899'],
    ['3K 123', '3K', '123'],
    ['U2 1234', 'U2', '1234'],
    ['AS 1', 'AS', '1'],
    ['BA286A', 'BA', '286A'],
    [' nh 7 ', 'NH', '7'],
    ['ＵＡ８３７', 'UA', '837'],
  ])('reads %j', (input, carrier, number) => {
    expect(parseFlightNumber(input)).toEqual({ carrier, number });
  });

  it.each(['', 'UA', '837', 'UA12345', '12 345', 'UA 0', 'UAL837', 'UA837AB', 'UA837.5'])(
    'rejects %j',
    (input) => {
      expect(parseFlightNumber(input)).toBeUndefined();
    },
  );

  it('round-trips through formatFlightNumber', () => {
    expect(formatFlightNumber(parseFlightNumber('ua0837')!)).toBe('UA 837');
    expect(formatFlightNumber({ carrier: '9C', number: '8899' })).toBe('9C 8899');
  });
});

describe('data', () => {
  it('gives every airport a valid IANA time zone', () => {
    const zones = new Set(allAirports().map((airport) => airport.tz));
    for (const tz of zones) {
      expect(() => new Intl.DateTimeFormat(undefined, { timeZone: tz }), tz).not.toThrow();
    }
  });

  it('has no duplicate codes', () => {
    const airports = codes(allAirports());
    expect(new Set(airports).size).toBe(airports.length);
    const airlines = codes(allAirlines());
    expect(new Set(airlines).size).toBe(airlines.length);
  });

  it('has well-formed records', () => {
    expect(allAirports().length).toBeGreaterThan(3500);
    for (const airport of allAirports()) {
      expect(airport.iata).toMatch(/^[A-Z]{3}$/);
      if (airport.icao) expect(airport.icao).toMatch(/^[A-Z]{4}$/);
      expect(airport.name).not.toBe('');
      expect(airport.country).toMatch(/^[A-Z]{2}$/);
      expect(Math.abs(airport.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(airport.lng)).toBeLessThanOrEqual(180);
    }
    expect(allAirlines().length).toBeGreaterThan(500);
    for (const airline of allAirlines()) {
      expect(airline.iata).toMatch(/^[A-Z0-9]{2}$/);
      if (airline.icao) expect(airline.icao).toMatch(/^[A-Z]{3}$/);
      expect(airline.name).not.toBe('');
    }
  });
});
