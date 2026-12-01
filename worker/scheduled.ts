/**
 * Cron maintenance (wrangler.jsonc `triggers.crons`). Services register tasks at module load:
 *
 *   registerMaintenance({ name: "trash-retention", run: (env) => purgeTrash(env) })
 *
 * Every task runs on every trigger, sequentially, isolated from the others' failures. Tasks must be
 * idempotent and bounded (the cron CPU limit is 30 s on the paid plan for < 1 h intervals).
 */
import { purgeExpiredSessions } from "./core/auth/sessions"
import type { Env } from "./env"

export interface MaintenanceTask {
  name: string
  run(env: Env, ctx: ExecutionContext): Promise<unknown>
}

const tasks = new Map<string, MaintenanceTask>()

export function registerMaintenance(task: MaintenanceTask): void {
  tasks.set(task.name, task)
}

export function maintenanceTasks(): MaintenanceTask[] {
  return [...tasks.values()]
}

registerMaintenance({
  name: "expired-sessions",
  run: (env) => purgeExpiredSessions(env.BUCKET),
})

export async function runScheduled(
  _controller: ScheduledController,
  env: Env,
  ctx: ExecutionContext
): Promise<void> {
  for (const task of maintenanceTasks()) {
    const started = Date.now()
    try {
      const result = await task.run(env, ctx)
      console.log(
        JSON.stringify({
          level: "info",
          msg: "maintenance",
          task: task.name,
          ms: Date.now() - started,
          result,
        })
      )
    } catch (error) {
      console.log(
        JSON.stringify({
          level: "error",
          msg: "maintenance failed",
          task: task.name,
          error: String(error),
        })
      )
    }
  }
}
