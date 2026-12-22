import type { WorldPhoto, WorldPlace, WorldPlaceQuery, WorldWeather } from '@tupa/schemas/world';

/** Each source stands alone. An installation can replace or leave out any of them. */
export interface PhotoSource {
  search(query: string): Promise<WorldPhoto[]>;
  /** Tells the source that someone chose this photo, when its terms ask for that. */
  used?(id: string): Promise<void>;
}
export interface PlaceSource {
  search(query: WorldPlaceQuery): Promise<WorldPlace[]>;
}
export interface WeatherSource {
  at(latitude: number, longitude: number): Promise<WorldWeather>;
}
export interface World {
  photos?: PhotoSource | undefined;
  places?: PlaceSource | undefined;
  weather?: WeatherSource | undefined;
}

/** The source refused or did not answer. The status is safe to log, the request is not. */
export class SourceError extends Error {
  constructor(readonly status: number) {
    super('world_source_unavailable');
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
