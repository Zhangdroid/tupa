import { core } from '@tupa/sdk/core';

/** Resolve identity within already authorized records, sorted by creation. */
export function ownParticipant<Person extends { payload: { member?: unknown } }>(
  people: readonly Person[],
  account: string | undefined,
  joined: boolean,
): Person | undefined {
  const linked =
    account === undefined ? -1 : people.findIndex(({ payload }) => payload.member === account);
  const first = people[0]?.payload.member;
  return people[core().tupa_participant(linked, Number(joined), Number(first != null))];
}
