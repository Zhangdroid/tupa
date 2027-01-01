/** Sets the clock. It then goes on by one millisecond whenever someone looks at it. */
export type SetClock = (time: Date) => void;

/**
 * The examples are written by the real server, which stamps everything with the time. While they are
 * written the clock is set by hand, so that a note can be two years old.
 */
export async function staged<Result>(work: (set: SetClock) => Promise<Result>): Promise<Result> {
  const RealDate = Date;
  let time = RealDate.now();
  const now = () => ++time;
  class StagedDate extends RealDate {
    constructor(...from: [] | [number]) {
      if (from.length) super(...from);
      else super(now());
    }
    static override now = now;
  }
  globalThis.Date = StagedDate as DateConstructor;
  try {
    return await work((to) => void (time = to.getTime()));
  } finally {
    globalThis.Date = RealDate;
  }
}

const SystemDate = Date;
/** Follows the clock of the page. Only a check of another day moves that one. */
export function follow(ahead: number) {
  // The two never read their clocks in the same moment.
  if (Math.abs(ahead) < 60_000) return void (globalThis.Date = SystemDate);
  globalThis.Date = class extends SystemDate {
    constructor(...from: [] | [number]) {
      if (from.length) super(...from);
      else super(SystemDate.now() + ahead);
    }
    static override now = () => SystemDate.now() + ahead;
  } as DateConstructor;
}
