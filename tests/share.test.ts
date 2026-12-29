import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { isDue, isWorthReading, leaseFor, mergeReads, nudgeFor, prKey, readsFor } from '../hooks/share'
import type { Reads } from '../hooks/share'
import { emptyWatch } from '../hooks/watch'
import type { Pr } from '../hooks/watch'

const MINUTE = 60_000
const REF = { orgUrl: 'https://dev.azure.com/contoso', id: 123 }
const URL = `${REF.orgUrl}/Shop/_git/web/pullrequest/123`

const pr = (over: Partial<Pr> = {}): Pr => ({
  id: 123,
  orgUrl: REF.orgUrl,
  project: 'Shop',
  repo: 'web',
  title: 'Add search',
  url: URL,
  status: 'active',
  target: 'main',
  sourceCommit: 'a1',
  authorId: 'me',
  hasConflicts: false,
  ci: [],
  threads: [],
  threadCounts: {},
  ...over,
})

test('one session polls: the lease is kept, runs out, and goes to one that can wake others', async () => {
  const held = leaseFor(null, 'a', true, 0)

  expect(held).toMatchObject({ sessionId: 'a', canWake: true })
  expect(leaseFor(held, 'b', true, 1000)).toBeNull()
  expect(leaseFor(held, 'a', true, 1000)?.sessionId).toBe('a')
  expect(leaseFor(held, 'b', false, 10 * MINUTE)?.sessionId).toBe('b')

  const terminal = leaseFor(null, 't', false, 0)

  expect(leaseFor(terminal, 'u', false, 1000)).toBeNull()
  expect(leaseFor(terminal, 'd', true, 1000)?.sessionId).toBe('d')
})

test('the same news wakes a stopped session once, again after a while, and then no more', async () => {
  const first = nudgeFor(null, 'build:7', 0)

  expect(first).toEqual({ news: 'build:7', at: 0, tries: 1 })
  expect(nudgeFor(null, '', 0)).toBeNull()
  expect(nudgeFor(first, 'build:7', MINUTE)).toBeNull()
  expect(nudgeFor(first, 'build:7', 3 * MINUTE)?.tries).toBe(2)
  expect(nudgeFor(first, 'build:8', MINUTE)?.tries).toBe(1)

  const last = { news: 'build:7', at: 0, tries: 4 }

  expect(nudgeFor(last, 'build:7', 1000 * MINUTE)).toBeNull()
  expect(isWorthReading({ at: 0, desktopId: 'local_b' }, first, 60 * MINUTE)).toBe(true)
  expect(isWorthReading({ at: 0, desktopId: 'local_b' }, last, 60 * MINUTE)).toBe(false)
  expect(isWorthReading({ at: 0, desktopId: null }, null, 60 * MINUTE)).toBe(false)
  expect(isWorthReading({ at: 0, desktopId: null }, null, MINUTE)).toBe(true)
  expect(isWorthReading(null, null, 0)).toBe(false)
})

test('the later read of a PR wins, without the reviewers\' texts, and a watch waits until all its PRs are read', async () => {
  const thread = { id: 5, lastCommentId: 1, author: 'Dana', text: 'Rename this', file: null, line: null }
  const early = { [prKey(REF)]: { at: 1, pr: pr(), error: null } }
  const late = { [prKey(REF)]: { at: 2, pr: pr({ hasConflicts: true, threads: [thread] }), error: null } }

  expect(mergeReads(late, early, 3)[prKey(REF)]?.pr?.hasConflicts).toBe(true)
  expect(mergeReads(early, late, 3)[prKey(REF)]?.pr?.threads).toEqual([{ ...thread, text: '' }])
  expect(mergeReads(early, {}, 48 * 60 * MINUTE)).toEqual({})
  expect(readsFor([REF, { ...REF, id: 124 }], early)).toBeNull()
  expect(readsFor([REF], early)).toMatchObject({ at: 1, error: null })
  expect(isDue(early[prKey(REF)], 5 * MINUTE, 4 * MINUTE)).toBe(false)
  expect(isDue(early[prKey(REF)], 5 * MINUTE, 5 * MINUTE)).toBe(true)
})

/** This session is s1; `entries` is what other sessions left in the store. */
function world(on: On, entries: Record<string, unknown>, sessions: Record<string, unknown>[] | null) {
  const clock = mock.clock(on)
  const saved = new Map<string, any>()
  const runs: string[] = []
  const sent: { session_id: string; message: string }[] = []
  const prompts: string[] = []

  on('session.id', () => ({ value: 's1' }))
  on('store.set', (_, e, next) => {
    saved.set(e.key, e.value)

    return next(e)
  })
  mock.store(on, entries)
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    const shown = {
      status: 'active',
      title: 'Add search',
      repository: { id: 'r1', name: 'web', project: { name: 'Shop' } },
      targetRefName: 'refs/heads/main',
      lastMergeSourceCommit: { commitId: 'a1' },
      mergeStatus: 'conflicts',
      createdBy: { id: 'me' },
    }

    runs.push(line)

    return { value: { exitCode: 0, stdout: JSON.stringify(/pr show/.test(line) ? shown : /policy/.test(line) ? [] : { value: [] }), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', (_, e) => {
    const call = e as unknown as { tool: string; session_id: string; message: string }
    const answer = (value: unknown) => ({ result: JSON.stringify(value), text: JSON.stringify(value) })

    if (!sessions) {
      return { deny: 'no such tool' }
    }
    if (call.tool.endsWith('__send_message')) {
      sent.push({ session_id: call.session_id, message: call.message })

      return answer('delivered')
    }
    if (call.tool.endsWith('__list_sessions')) {
      return answer(sessions.filter(one => !one.isArchived))
    }

    return answer(call.session_id === 'self' ? { sessionId: 'local_s1' } : sessions.find(one => one.sessionId === call.session_id))
  })
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)

    return { text: e.text }
  })

  return { clock, saved, runs, sent, prompts }
}

const START = { cwd: '/', surface: 'desktop', isInteractive: false } as const
const WATCH = { ...emptyWatch(), prs: [REF] }

test('a session without a watch polls for a stopped one and wakes it, once for the same news', async ($, on) => {
  const { clock, saved, runs, sent, prompts } = world(
    on,
    { 'watch:s2': WATCH, 'beat:s2': { at: -10 * MINUTE, desktopId: 'local_s2' } },
    [{ sessionId: 'local_s2', isArchived: false, live: false }],
  )

  await $.session.start(START)
  await clock.advance(10)

  expect(runs.filter(line => /pr show/.test(line)).length).toBe(1)
  expect(sent.map(one => one.session_id)).toEqual(['local_s2'])
  expect(saved.get('nudge:s2')).toMatchObject({ news: 'conflict:123:a1', tries: 1 })
  expect(prompts).toEqual([])

  await clock.advance(2 * MINUTE)
  expect(sent.length).toBe(1)
  expect(runs.filter(line => /pr show/.test(line)).length).toBe(1)

  await clock.advance(2 * MINUTE)
  expect(sent.length).toBe(2)
})

test('a silent session that still runs is not woken, and an archived one is left alone', async ($, on) => {
  const silent = { at: -10 * MINUTE }
  const { clock, saved, sent } = world(
    on,
    { 'watch:s2': WATCH, 'beat:s2': { ...silent, desktopId: 'local_s2' }, 'watch:s3': WATCH, 'beat:s3': { ...silent, desktopId: 'local_s3' } },
    [
      { sessionId: 'local_s2', isArchived: false, live: true },
      { sessionId: 'local_s3', isArchived: true },
    ],
  )

  await $.session.start(START)
  await clock.advance(MINUTE)

  expect(sent).toEqual([])
  expect(saved.get('beat:s3')).toMatchObject({ desktopId: null })
})

test('a session takes its PRs from the one that polls, without az, and drops its own wake-up', async ($, on) => {
  const reads: Reads = { [prKey(REF)]: { at: 0, pr: pr({ hasConflicts: true }), error: null } }
  const { clock, saved, runs, prompts } = world(
    on,
    { 'watch:s1': WATCH, reads, poller: { sessionId: 's9', canWake: true, until: 60 * MINUTE }, 'nudge:s1': { news: 'x', at: 0, tries: 1 } },
    [],
  )

  await $.session.start(START)
  await clock.advance(MINUTE)

  expect(runs).toEqual([])
  expect(prompts.length).toBe(1)
  expect(prompts[0]).toContain('has merge conflicts with main')
  expect(saved.get('watch:s1')).toMatchObject({ handled: ['conflict:123:a1'] })
  expect(saved.get('beat:s1')).toMatchObject({ desktopId: 'local_s1' })
})

test('in a terminal nobody stopped is read or woken, and the polling goes over when its session is gone', async ($, on) => {
  const { clock, saved, runs, sent } = world(
    on,
    {
      'watch:s1': WATCH,
      'watch:s2': { ...WATCH, prs: [{ ...REF, id: 124 }] },
      'beat:s2': { at: -10 * MINUTE, desktopId: null },
      poller: { sessionId: 's9', canWake: false, until: MINUTE },
    },
    null,
  )

  await $.session.start(START)
  await clock.advance(MINUTE / 2)
  expect(runs).toEqual([])

  await clock.advance(MINUTE)
  expect(saved.get('poller')).toMatchObject({ sessionId: 's1', canWake: false })
  expect(runs.some(line => /--id 123\b/.test(line))).toBe(true)
  expect(runs.some(line => /--id 124\b/.test(line))).toBe(false)
  expect(sent).toEqual([])
})

test('a session that ends hands the polling over and can still be woken', async ($, on) => {
  const { clock, saved } = world(on, { 'watch:s1': WATCH }, [])

  on('session.end', (_, e) => ({ sessionId: e.sessionId }))

  await $.session.start(START)
  await clock.advance(MINUTE)
  expect(saved.get('poller')).toMatchObject({ sessionId: 's1' })

  await $.session.end({ reason: 'other', sessionId: 's1' } as never)
  expect(saved.get('beat:s1')).toEqual({ at: 0, desktopId: 'local_s1' })

  await $.session.end({ reason: 'clear', sessionId: 's1' } as never)
  expect(saved.get('beat:s1')).toEqual({ at: 0, desktopId: null })
})
