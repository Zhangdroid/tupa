import { firstFace, type PersonFace, tintOf } from './faces';
import type { Account } from './index';
import { preferences } from './preferences';

/** What stands for a person: the face they chose, else their photo, else a face of their own. */
export interface Look {
  /** Another one for every other look: the face, or the ID of the photo. */
  id: string;
  /** False while they show the face that everyone starts with. */
  isChosen: boolean;
  face: PersonFace;
  tint: ReturnType<typeof tintOf>;
}

export function lookOf(user: string | undefined, chosen?: PersonFace, photo?: string): Look {
  const face = chosen ?? firstFace(user);
  return {
    id: chosen ?? photo ?? face,
    isChosen: !!(chosen ?? photo),
    face,
    tint: tintOf(face),
  };
}

/**
 * How the signed-in person looks now, asked from the server. What this page remembers may be older
 * than a change on another device, so ask before writing it down where others see it.
 */
export async function latestLook(
  account: Account,
  own = preferences,
): Promise<(Look & { photo?: Blob }) | undefined> {
  const { client, state } = account;
  if (state.status !== 'signed-in') return;
  await own.sync(client, state.user.id);
  const chosen = own.values.face;
  const { id, photo } = await client.account();
  if (id !== state.user.id) return;
  // Then the corner of this page is behind as well.
  if (photo !== undefined && photo !== (state.user.photo?.id ?? null)) void account.restore();
  const look = lookOf(id, chosen, photo ?? undefined);
  return chosen || !photo ? look : { ...look, photo: await client.accountPhoto() };
}
