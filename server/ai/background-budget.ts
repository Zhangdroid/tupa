import {
  backgroundLimits,
  backgroundStatus,
  backgroundTask,
  identifier,
} from '@tupa/schemas/inference';
import { z } from 'zod';
import type { DB, Statement } from '../core/platform';

type Task = z.infer<typeof backgroundTask>;
export const budgetInput = backgroundLimits.extend({
  tasks: z.partialRecord(backgroundTask, backgroundLimits).default({}),
  prices: z.record(identifier, z.int().nonnegative()).default({}),
});
type Budget = z.output<typeof budgetInput>;

function period(now: Date) {
  return {
    month: now.toISOString().slice(0, 7),
    resetsAt: Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  };
}

export class BudgetExhausted extends Error {
  constructor(readonly resetsAt: number) {
    super('background_budget_exhausted');
  }
}

export function backgroundBudget(budget: Budget) {
  const { tasks, prices, ...limits } = budget;
  function price(task: Task, id: string, remote: boolean) {
    const cost = Object.hasOwn(prices, id) ? prices[id]! : 0;
    if (remote && !cost && (limits.maxMicros !== undefined || tasks[task]?.maxMicros !== undefined))
      throw Error('missing_background_price');
    return cost;
  }
  return {
    price,
    async reserve(
      db: DB,
      task: Task,
      id: string,
      remote: boolean,
      large: boolean,
      live?: Statement,
    ) {
      const cost = price(task, id, remote);
      const { month, resetsAt } = period(new Date());
      const cap = tasks[task];
      // Admission and accounting are one write, including the very first call of a month.
      // Use subtraction so adding two user-supplied safe integers cannot overflow.
      const max = Number.MAX_SAFE_INTEGER;
      // The lease, owner and revision are checked in the reservation statement.
      // The subquery is supplied by the server, and all values are bound.
      const [guard, ...params] = live ?? ['SELECT 1'];
      const changed = await db.run(
        `INSERT INTO background_usage(month,task,calls,remote,large,micros)
         SELECT ?,?,1,?,?,? FROM (
           SELECT coalesce(sum(calls),0) AS n, coalesce(sum(micros),0) AS cost,
             coalesce(sum(calls) FILTER (WHERE task=?),0) AS task_n,
             coalesce(sum(micros) FILTER (WHERE task=?),0) AS task_cost
           FROM background_usage WHERE month=?
         ) WHERE n < ? AND cost <= ? AND task_n < ? AND task_cost <= ? AND EXISTS(${guard})
         ON CONFLICT(month,task) DO UPDATE SET calls=calls+1,remote=remote+excluded.remote,
           large=large+excluded.large,micros=micros+excluded.micros`,
        month,
        task,
        Number(remote),
        Number(large),
        cost,
        task,
        task,
        month,
        limits.maxCalls ?? max,
        (limits.maxMicros ?? max) - cost,
        cap?.maxCalls ?? max,
        (cap?.maxMicros ?? max) - cost,
        ...params,
      );
      if (changed !== 1) {
        if (live && !(await db.all(guard, ...params)).length) throw Error('stale_source');
        throw new BudgetExhausted(resetsAt);
      }
    },
    async status(db: DB, privacy: string) {
      const window = period(new Date());
      const rows = await db.all<{
        task: Task;
        calls: number;
        remote: number;
        large: number;
        micros: number;
      }>('SELECT task,calls,remote,large,micros FROM background_usage WHERE month=?', window.month);
      return backgroundStatus.parse({
        ...window,
        privacy,
        limits,
        calls: rows.reduce((sum, r) => sum + r.calls, 0),
        reservedMicros: rows.reduce((sum, r) => sum + r.micros, 0),
        tasks: backgroundTask.options.map((task) => {
          const row = rows.find((r) => r.task === task);
          return {
            task,
            limits: tasks[task] ?? {},
            calls: row?.calls ?? 0,
            remoteCalls: row?.remote ?? 0,
            largeCalls: row?.large ?? 0,
            reservedMicros: row?.micros ?? 0,
          };
        }),
      });
    },
  };
}
