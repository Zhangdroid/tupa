import { uuid } from '@tupa/schemas';
import { CloudError, TupaClient, type SharedZone } from './index';

export function reviewInvitation(link: string, transport: typeof fetch = fetch) {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw Error('invalid_invitation');
  }
  if (link !== url.origin + '/share' + url.hash || !/^#[a-f0-9]{64}$/.test(url.hash))
    throw Error('invalid_invitation');
  const origin = url.origin;
  // Use the same HTTPS and loopback policy as the client. This makes no request.
  const client = new TupaClient(origin);
  let claimed = false;
  return Object.freeze({
    origin: client.homeOrigin,
    async accept(name: string, decision: { confirm: true; origin: string }) {
      if (decision?.confirm !== true || decision.origin !== origin)
        throw Error('host_confirmation_required');
      if (claimed) throw Error('claim_started');
      claimed = true;
      const result = await TupaClient.accept(link, name, (target, init) =>
        transport(target, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' }),
      );
      if (
        !uuid.safeParse(result.contact).success ||
        !/^guest_[a-f0-9]{64}$/.test(result.remote.credentials.accessToken) ||
        !Number.isSafeInteger(result.expires) ||
        result.expires <= Date.now() ||
        (result.code !== undefined && !/^[a-f0-9]{8}$/.test(result.code))
      )
        throw Error('invalid_claim');
      return result;
    },
  });
}

type Visit = { remote: TupaClient; contact: string };
type State = 'unavailable' | 'access_lost' | 'pending' | 'active';
export interface GuestDirectory {
  origin: string;
  contact: string;
  state: State;
  items: SharedZone[];
}

// Caller explicitly chooses which existing guest sessions to refresh. Never
// route a personal session through a visited host or persist a bearer here.
export async function guestHomes(visits: readonly Visit[]): Promise<GuestDirectory[]> {
  const seen = new Set<string>();
  const requests = visits.map(({ remote, contact }) => {
    const { accessToken, refreshToken, zoneId } = remote.credentials;
    const origin = remote.homeOrigin;
    const key = JSON.stringify([origin, contact]);
    if (
      !uuid.safeParse(contact).success ||
      !/^guest_[a-f0-9]{64}$/.test(accessToken) ||
      refreshToken !== undefined ||
      zoneId !== undefined ||
      seen.has(key)
    )
      throw Error('invalid_guest_scope');
    seen.add(key);
    return { remote, contact, origin, accessToken };
  });
  const directories = await Promise.all(
    requests.map(async ({ remote, contact, origin, accessToken }): Promise<GuestDirectory> => {
      const missing: GuestDirectory = { origin, contact, state: 'unavailable', items: [] };
      try {
        if (remote.credentials.accessToken !== accessToken) return missing;
        const page = await remote.shared();
        if (
          remote.credentials.accessToken !== accessToken ||
          page.id !== contact ||
          !Array.isArray(page.items)
        )
          return missing;
        if (page.state === 'pending' && !page.items.length) return { ...missing, state: 'pending' };
        if (page.state !== 'active') return missing;
        const ids = new Set<string>();
        const items: SharedZone[] = [];
        for (const { zoneId, name, role, expires } of page.items) {
          if (
            !uuid.safeParse(zoneId).success ||
            ids.has(zoneId) ||
            typeof name !== 'string' ||
            (role !== 'view' && role !== 'edit') ||
            !Number.isSafeInteger(expires)
          )
            return missing;
          ids.add(zoneId);
          if (expires > Date.now()) items.push({ zoneId, name, role, expires });
        }
        return { origin, contact, state: 'active', items };
      } catch (error) {
        if (
          remote.credentials.accessToken === accessToken &&
          error instanceof CloudError &&
          error.status === 401 &&
          error.message === 'invalid_guest'
        )
          return { ...missing, state: 'access_lost' };
        return missing;
      }
    }),
  );
  // A session can change while another host is still responding.
  const now = Date.now();
  return directories.map((directory, index) => {
    const request = requests[index]!;
    const { accessToken, refreshToken, zoneId } = request.remote.credentials;
    if (accessToken !== request.accessToken || refreshToken !== undefined || zoneId !== undefined)
      return { ...directory, state: 'unavailable', items: [] };
    return { ...directory, items: directory.items.filter((item) => item.expires > now) };
  });
}
