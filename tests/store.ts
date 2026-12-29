import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'

/** `mock.store`, with what the plugin writes also kept in `saved` for the test to read: a test hooks `store.set` only once, so its own hook goes around the mock's. */
export function keepStore(on: On, saved: Map<string, any>, entries: Record<string, unknown> = {}) {
  const around = (name: string, hook: (...args: any[]) => unknown) =>
    (on as any)(
      name,
      name === 'store.set'
        ? ($: unknown, e: { key: string; value: unknown }, next: unknown) => {
            saved.set(e.key, e.value)

            return hook($, e, next)
          }
        : hook,
    )

  mock.store(around as unknown as On, entries)
}
