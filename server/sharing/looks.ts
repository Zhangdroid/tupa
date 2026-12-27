import type { CloudRecord } from '@tupa/schemas';
import { firstFace, personFaces, type PersonFace } from '@tupa/schemas/faces';
import { photoLimit } from '@tupa/schemas/profile';
import { giveAsset, takeAsset } from '../assets/routes';
import { encode, photoType } from '../assets/pictures';
import { digest, Failure, id, type Platform, type Principal } from '../core/platform';
import { keepServerProblem } from '../core/problems';
import { Records } from '../records/records';
import { changeHints } from '../records/sync-watch';

interface Pending {
  user: string;
  changed: number;
  turn: number;
  attempts: number;
}
interface Row {
  doc: string;
  space: string;
  /** 1 in a zone of their own that holds a trip. */
  own: number;
}
type Person = CloudRecord & { space: string };
interface Look {
  face?: PersonFace | undefined;
  /** The hash of the file. */
  photo?: string | undefined;
}

const attemptsLeft = 'attempts<8';
const time = (clock: string | undefined) => (clock ? Number(clock.split('-')[0]) : 0);
const isFace = (face: unknown): face is PersonFace => personFaces.includes(face as PersonFace);

/** When someone in a trip got the look they have there. */
const dressed = ({ clocks }: CloudRecord) =>
  [clocks['p:emoji'], clocks['p:assetId']].reduce((a = '', b = '') => (a > b ? a : b)) || undefined;
/**
 * The look that a trip gave someone before they said who they are, or while they did. The account
 * replaces it, however old its own look is.
 */
const isGiven = (person: CloudRecord) =>
  (dressed(person) ?? '') <= (person.clocks['p:member'] ?? '');

/** The clock, or the next one after the other when that is later. */
function after(clock: string, other = '') {
  if (clock > other) return clock;
  const [ms = '', count = ''] = other.split('-');
  return other.replace(`${ms}-${count}`, `${ms}-${String(Number(count) + 1).padStart(6, '0')}`);
}

const lookOf = ({ payload: { emoji, assetId } }: CloudRecord): Look =>
  typeof assetId === 'string' ? { photo: assetId } : isFace(emoji) ? { face: emoji } : {};
const wears = ({ payload: { emoji, assetId } }: CloudRecord, { face, photo }: Look) =>
  photo ? assetId === photo && !emoji : emoji === face && !assetId;

/**
 * The person in every trip that they may edit. As in the apps, the first one in a trip of their own
 * is they, until someone else is linked to their account.
 */
async function everywhere({ db }: Platform, user: string) {
  const rows = await db.all<Row>(
    `SELECT r.doc,z.space,s.owner=? AND EXISTS(
       SELECT 1 FROM records t WHERE t.zone=z.id AND t.type='tupa.trip' AND t.deleted=0) AS own
     FROM zones z JOIN spaces s ON s.id=z.space JOIN users o ON o.id=s.owner
     JOIN records r ON r.zone=z.id AND r.type='tupa.participant' AND r.deleted=0
     WHERE o.deleting=0 AND z.id IN (
       SELECT z.id FROM zones z JOIN spaces s ON s.id=z.space WHERE s.owner=?
       UNION SELECT zone FROM zone_members WHERE user=? AND role='edit')
     ORDER BY json_extract(r.doc,'$.createdAt'),r.id`,
    user,
    user,
    user,
  );
  const zones = Map.groupBy(
    rows.map(({ doc, ...row }) => ({ ...(JSON.parse(doc) as CloudRecord), ...row })),
    (person) => person.zoneId,
  );
  return [...zones.values()].flatMap((people): Person[] => {
    const linked = people.find(({ payload }) => payload.member === user);
    const [first] = people;
    return linked ? [linked] : first!.own && !first!.payload.member ? [first!] : [];
  });
}

/** Whether they chose the look in the trip themselves. */
async function isOwnChoice({ db }: Platform, user: string, person: Person) {
  if (isGiven(person) && person.payload.member) return false;
  const [first] = await db.all<{ by: string }>(
    `SELECT json_extract(doc,'$.updatedBy') AS by FROM changes WHERE zone=? AND id=?
     AND (json_extract(doc,'$.clocks."p:emoji"')=? OR json_extract(doc,'$.clocks."p:assetId"')=?)
     ORDER BY seq LIMIT 1`,
    person.zoneId,
    person.id,
    dressed(person)!,
    dressed(person)!,
  );
  return first?.by === user;
}

/** Brings the latest look of one person to where it is missing. Returns how many places it wrote. */
async function bring(platform: Platform, { user, changed }: Pending, limit: number) {
  const { db } = platform;
  const people = await everywhere(platform, user);
  if (!people.length) return 0;
  const [account] = await db.all<{ face: string | null; photo: string | null }>(
    `SELECT (SELECT value FROM user_settings WHERE user=? AND key='face') AS face,
     (SELECT id FROM user_photos WHERE user=?) AS photo`,
    user,
    user,
  );
  let written = 0;
  let file: ArrayBuffer | undefined;
  // What the account shows, unless they chose something else in a trip since.
  let look: Look | undefined;
  let clock = `${String(changed).padStart(13, '0')}-000000-${user}`;
  const later = people
    .filter((person) => dressed(person) && time(dressed(person)) > changed)
    .toSorted((a, b) => (dressed(a)! < dressed(b)! ? 1 : -1));
  for (const person of later) {
    const own = lookOf(person);
    const isSame = own.photo
      ? !account!.face && !!account!.photo && own.photo.startsWith(account!.photo)
      : own.face === (account!.face ?? (account!.photo ? undefined : firstFace(user)));
    if (isSame || (!own.photo && !own.face) || !(await isOwnChoice(platform, user, person)))
      continue;
    if (own.photo) {
      file = await takeAsset(platform, person.zoneId, own.photo, photoLimit);
      const type = file && photoType(new Uint8Array(file));
      // Older apps kept whole pictures there, which an account does not take.
      if (!file || !type) continue;
      await db.batch([
        [
          `INSERT INTO user_photos(user,id,type,data,updated) VALUES(?,?,?,?,?)
           ON CONFLICT(user) DO UPDATE SET id=excluded.id,type=excluded.type,
           data=excluded.data,updated=excluded.updated`,
          user,
          own.photo.slice(0, 32),
          type,
          encode(new Uint8Array(file)),
          time(dressed(person)),
        ],
        ["DELETE FROM user_settings WHERE user=? AND key='face'", user],
        // Their next choice may already be on its way, so this one keeps its own time.
        ['UPDATE user_looks SET changed=? WHERE user=?', time(dressed(person)), user],
      ]);
    } else
      await db.batch([
        [
          `INSERT INTO user_settings(user,key,value,updated) VALUES(?,'face',?,?)
           ON CONFLICT(user,key) DO UPDATE SET value=excluded.value,updated=excluded.updated`,
          user,
          own.face!,
          time(dressed(person)),
        ],
        ['UPDATE user_looks SET changed=? WHERE user=?', time(dressed(person)), user],
      ]);
    written++;
    look = own;
    clock = dressed(person)!;
    break;
  }
  if (!look) {
    // Nobody chose anything yet.
    if (!changed) return written;
    if (account!.face || !account!.photo)
      look = { face: isFace(account!.face) ? account!.face : firstFace(user) };
    else {
      const [photo] = await db.all<{ data: string }>(
        'SELECT data FROM user_photos WHERE user=?',
        user,
      );
      if (!photo) return written;
      file = Uint8Array.from(atob(photo.data), (letter) => letter.charCodeAt(0)).buffer;
      look = { photo: await digest(file) };
    }
  }
  for (const person of people) {
    if (written >= limit) break;
    const { zoneId, space, payload } = person;
    const isOld = !dressed(person) || isGiven(person) || dressed(person)! < clock;
    if (wears(person, look) || !isOld) continue;
    if (look.photo)
      try {
        await giveAsset(platform, zoneId, look.photo, file!);
      } catch (error) {
        // A full storage does not get better by trying again.
        if (error instanceof Failure && error.message === 'quota_exceeded') continue;
        throw error;
      }
    const who: Principal = {
      user,
      device: 'server',
      token: '',
      scope: 'session',
      zone: null,
      space,
      zoneId,
      admin: 0,
      verified: 0,
    };
    const gone = look.photo ? 'emoji' : 'assetId';
    await new Records(db, who, platform.catalog).mutate(
      {
        id: person.id,
        op: id(),
        patch: look.photo ? { assetId: look.photo } : { emoji: look.face },
        unset: gone in payload ? [gone] : [],
        // The time of the choice, so that a later one always wins wherever it was made.
        clock: isGiven(person) ? after(clock, person.clocks['p:member']) : clock,
      },
      'edit',
    );
    changeHints(db).wake(zoneId);
    written++;
  }
  return written;
}

/**
 * Someone who changes their face or photo looks like that everywhere: in their account and in each
 * of their trips, wherever they changed it and whatever app or version they and the others use.
 * Triggers note who may look different somewhere. What does not fit into `limit` places follows
 * within a minute. Returns how many places it wrote.
 */
export async function bringLooks(platform: Platform, limit: number, user = '') {
  const { db } = platform;
  let written = 0;
  // Bringing a look along is a change too, which a second turn looks at.
  for (let round = 0; round < 3 && written < limit; round++) {
    const [next] = await db.all<Pending>(
      `SELECT user,changed,turn,attempts FROM user_looks
       WHERE turn<>done AND due<=? AND ${attemptsLeft} ORDER BY user=? DESC,due LIMIT 1`,
      Date.now(),
      user,
    );
    if (!next) break;
    try {
      const now = await bring(platform, next, limit - written);
      written += now;
      // Later changes have a higher turn and stay.
      if (written < limit)
        await db.run('UPDATE user_looks SET done=? WHERE user=?', next.turn, next.user);
    } catch (error) {
      await db.run(
        'UPDATE user_looks SET attempts=attempts+1,due=? WHERE user=?',
        Date.now() + 30000 * 2 ** next.attempts,
        next.user,
      );
      await keepServerProblem(platform, error, 'looks');
    }
  }
  return written;
}

/**
 * After a request that may have changed how its caller looks. The answer waits, so that a device
 * that syncs next sees it. What fails follows by itself.
 */
export const followLook = (platform: Platform, user: string) =>
  bringLooks(platform, 4, user).catch((error: unknown) =>
    keepServerProblem(platform, error, 'looks'),
  );
