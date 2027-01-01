import type {
  WorldFlightQuery,
  WorldFlights,
  WorldLandmark,
  WorldLandmarkQuery,
  WorldPageProblem,
  WorldPageQuery,
  WorldPhoto,
  WorldPlace,
  WorldPlaceQuery,
  WorldRateQuery,
  WorldRates,
  WorldWeather,
  WorldWeatherDays,
} from '@tupa/schemas/world';

interface Named {
  /** Who answers, shown to the administrator. */
  name?: string;
}
/** Each source stands alone. An installation can replace or leave out any of them. */
export interface PhotoSource extends Named {
  search(query: string): Promise<WorldPhoto[]>;
  /** Tells the source that someone chose this photo, when its terms ask for that. */
  used?(id: string): Promise<void>;
}
export interface PlaceSource extends Named {
  search(query: WorldPlaceQuery): Promise<WorldPlace[]>;
}
export interface WeatherSource extends Named {
  at(latitude: number, longitude: number): Promise<WorldWeather>;
  /** Days that `at` does not reach: how they were, or what they usually bring. */
  days?(latitude: number, longitude: number, start: string, end: string): Promise<WorldWeatherDays>;
}
export interface LandmarkSource extends Named {
  /** Resolves to null unless exactly one sight near the point has this name. */
  find(query: WorldLandmarkQuery): Promise<WorldLandmark | null>;
}
export interface RateSource extends Named {
  /** The rate of each day from `start` to `end`. Empty when it does not know one of the two. */
  between(query: WorldRateQuery): Promise<WorldRates>;
}
export interface FlightSource extends Named {
  /** Every leg that leaves on this day. The day and times are those of each airport. */
  find(query: WorldFlightQuery): Promise<WorldFlights>;
}
export interface OutsidePage {
  /** Where it was in the end, after every redirect. */
  url: string;
  type: string;
  body: ReadableStream<Uint8Array>;
}
export interface PageSource extends Named {
  /** Fails with a `PageError`. It has to refuse every address inside a private network. */
  read(query: WorldPageQuery): Promise<OutsidePage>;
}
export interface World {
  photos?: PhotoSource | undefined;
  places?: PlaceSource | undefined;
  weather?: WeatherSource | undefined;
  landmarks?: LandmarkSource | undefined;
  rates?: RateSource | undefined;
  flights?: FlightSource | undefined;
  pages?: PageSource | undefined;
}

/** The source refused or did not answer. The status is safe to log, the request is not. */
export class SourceError extends Error {
  constructor(readonly status: number) {
    super('world_source_unavailable');
  }
}

/** Why a page did not come. It never names the address. */
export class PageError extends Error {
  constructor(readonly problem: WorldPageProblem) {
    super(problem);
  }
}

/** Reads JSON from a fixed host. It never follows a redirect and gives up after a few seconds. */
export async function readJson(
  transport: typeof fetch,
  url: URL,
  headers: Record<string, string> = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await transport(url, {
      headers: { Accept: 'application/json', ...headers },
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new SourceError(0);
  }
  if (!response.ok) throw new SourceError(response.status);
  return response.json();
}
