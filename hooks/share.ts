import type { Pr, PrRef, Watch, Work, WorkRef } from './watch'

/** How often a session looks at the shared store; only the polling one goes to Azure DevOps. */
export const TICK_MS = 20_000

const LEASE_MS = 90_000
const BEAT_MS = 60_000
const SILENT_MS = 150_000

/** How long after each wake-up that brought no session back the next one goes out; past the last, it is given up. */
const RETRY_MS = [3, 30, 180].map(minutes => minutes * 60_000)

const KEPT_MS = 24 * 60 * 60_000

/** Who polls for every session. `canWake`: it runs in the Desktop app, which can start a stopped session. */
export type Lease = { sessionId: string; canWake: boolean; until: number }

/** When a watching session was last heard, and the id the Desktop app knows it by. */
export type Beat = { at: number; desktopId: string | null }

/** The wake-ups sent to a stopped session for the same news. */
export type Nudge = { news: string; at: number; tries: number }

/** A pull request as last read; `at` is when that read began. */
export type Entry = { at: number; pr: Pr | null; error: string | null }

export type Reads = Record<string, Entry>

export type WorkRead = { at: number; ref: WorkRef | null; work: Work | null; category: string | null }

export const prKey = (ref: PrRef) => `${ref.orgUrl}|${ref.id}`

export const isActive = (watch: Watch) => watch.prs.length > 0 && !watch.isFinished

/** The lease this session polls under, or null while another one's holds. A session that can wake others takes over from one that can't. */
export function leaseFor(held: Lease | null, sessionId: string, canWake: boolean, now: number): Lease | null {
  const isFree = !held || held.until <= now || held.sessionId === sessionId || (canWake && !held.canWake)

  return isFree ? { sessionId, canWake, until: now + LEASE_MS } : null
}

/** Whether a held lease has to be written again: not on every tick. */
export const isLeaseFresh = (held: Lease | null, next: Lease, now: number) =>
  held?.sessionId === next.sessionId && held.canWake === next.canWake && held.until - now > LEASE_MS / 2

export const isBeatDue = (beat: Beat | null, desktopId: string | null, now: number) => !beat || beat.desktopId !== desktopId || now - beat.at >= BEAT_MS

export const isHeard = (beat: Beat | null, now: number) => !!beat && now - beat.at < SILENT_MS

const isGivenUp = (nudge: Nudge | null) => (nudge?.tries ?? 0) > RETRY_MS.length

/** Whether anyone would hear of a session's PRs: it runs, or the Desktop app can still start it. */
export const isWorthReading = (beat: Beat | null, nudge: Nudge | null, now: number) => isHeard(beat, now) || (!!beat?.desktopId && !isGivenUp(nudge))

/** The wake-up to send a stopped session for this news, or null: already sent, or not due again yet. */
export function nudgeFor(sent: Nudge | null, news: string, now: number): Nudge | null {
  if (!news) {
    return null
  }
  if (!sent || sent.news !== news) {
    return { news, at: now, tries: 1 }
  }

  return !isGivenUp(sent) && now - sent.at >= (RETRY_MS[sent.tries - 1] ?? Infinity) ? { news, at: now, tries: sent.tries + 1 } : null
}

/** Whether a read is old enough to do again; half a tick early, or every read would slip by one. */
export const isDue = (entry: Entry | undefined, everyMs: number, now: number) => !entry || now - entry.at >= everyMs - TICK_MS / 2

/** Whether a read is from before everything was stopped or asleep: a fresh one is on its way, so nothing is judged on it. */
export const isStale = (at: number, everyMs: number, now: number) => now - at >= everyMs + LEASE_MS

/** The later read of each PR wins; those nobody has read for a day are dropped, and so are the reviewers' texts. */
export function mergeReads(held: Reads, fresh: Reads, now: number): Reads {
  const merged: Reads = Object.fromEntries(Object.entries(held).filter(([, entry]) => now - entry.at < KEPT_MS))

  for (const [key, entry] of Object.entries(fresh)) {
    if ((merged[key]?.at ?? -Infinity) <= entry.at) {
      merged[key] = entry.pr ? { ...entry, pr: { ...entry.pr, threads: entry.pr.threads.map(thread => ({ ...thread, text: '' })) } } : entry
    }
  }

  return merged
}

/** A watch's PRs from the shared reads, as old as the oldest of them; null until each has been read. */
export function readsFor(refs: readonly PrRef[], reads: Reads): { at: number; prs: Pr[]; error: string | null } | null {
  const entries = refs.map(ref => reads[prKey(ref)])

  if (entries.length === 0 || entries.some(entry => !entry)) {
    return null
  }

  const known = entries as Entry[]

  return {
    at: Math.min(...known.map(entry => entry.at)),
    prs: known.flatMap(entry => entry.pr ?? []),
    error: known.find(entry => entry.error)?.error ?? null,
  }
}

/** What a stopped session is told: only that there is news. Its own plugin sends the rest once it runs. */
export const NUDGE_TEXT =
  "PR watch: there is news on this session's pull requests. The ado-pr-watch plugin here sends the details as the next message, so do nothing about this one: answer in one short line."
