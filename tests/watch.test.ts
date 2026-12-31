import { expect, test } from 'claude-code/testing'

import {
  azErrorOf,
  bandOf,
  boardMovesPrompt,
  ciOf,
  emptyLive,
  eventsOf,
  isRowShown,
  lineTone,
  orderRows,
  pickTask,
  prLineOf,
  prRefOf,
  settingsOf,
  threadCountsOf,
  threadsPrompt,
  threadsOf,
  workItemOf,
  workLineOf,
  workRefOf,
} from '../hooks/watch'
import type { Pr, WorkItem } from '../hooks/watch'

const pr = (over: Partial<Pr> = {}): Pr => ({
  id: 1,
  orgUrl: 'https://dev.azure.com/org',
  project: 'Shop',
  repo: 'web',
  title: 't',
  url: 'u',
  status: 'active',
  target: 'development',
  sourceCommit: 'a1',
  authorId: 'me',
  hasConflicts: false,
  ci: [],
  threads: [],
  threadCounts: {},
  ...over,
})

test('a PR URL gives its organization and id', async () => {
  expect(prRefOf('https://dev.azure.com/contoso/Shop/_git/web/pullrequest/456')).toEqual({ orgUrl: 'https://dev.azure.com/contoso', id: 456 })
  expect(prRefOf('https://contoso.visualstudio.com/Shop/_git/web/pullrequest/12')).toEqual({ orgUrl: 'https://contoso.visualstudio.com', id: 12 })
  expect(prRefOf('https://github.com/a/b/pull/1')).toBeNull()
})

test('only build and status policies are CI', async () => {
  const ci = ciOf([
    { status: 'rejected', configuration: { type: { displayName: 'Build' }, settings: { displayName: 'CI' } }, context: { buildId: 9 } },
    { status: 'approved', configuration: { type: { displayName: 'Required reviewers' } } },
  ])

  expect(ci).toEqual([{ name: 'CI', state: 'failed', buildId: 9 }])
})

test("a thread counts while its last word is someone else's", async () => {
  const thread = (status: string, ...authors: string[]) => ({
    id: 5,
    status,
    comments: authors.map((id, n) => ({ id: n + 1, author: { id, displayName: id }, content: `c${n}` })),
  })

  expect(threadsOf([thread('active', 'reviewer')], 'me').map(one => one.lastCommentId)).toEqual([1])
  expect(threadsOf([thread('active', 'reviewer', 'me')], 'me')).toEqual([])
  expect(threadsOf([thread('active', 'reviewer', 'me', 'reviewer')], 'me').map(one => one.lastCommentId)).toEqual([3])
  expect(threadsOf([thread('fixed', 'reviewer')], 'me')).toEqual([])
  expect(threadsOf([{ ...thread('active', 'me'), properties: { CodeReviewThreadType: 'VoteUpdate' } }], 'me')).toEqual([])
})

test('each failure, conflict and reply is handed over once', async () => {
  const failing = pr({ ci: [{ name: 'b', state: 'failed', buildId: 7 }], hasConflicts: true })
  const first = eventsOf([failing], [])

  expect([first.failures.length, first.conflicts.length]).toEqual([1, 1])

  const again = eventsOf([failing], first.handled)

  expect([again.failures.length, again.conflicts.length]).toEqual([0, 0])
  expect(eventsOf([pr({ ci: [{ name: 'b', state: 'failed', buildId: 8 }] })], first.handled).failures.length).toBe(1)
  expect(eventsOf([pr({ hasConflicts: true, sourceCommit: 'b2' })], first.handled).conflicts.length).toBe(1)
})

test('merged only when every PR is merged; an abandoned one is reported', async () => {
  expect(eventsOf([pr({ status: 'completed' }), pr({ id: 2 })], []).isMerged).toBe(false)
  expect(eventsOf([pr({ status: 'completed' }), pr({ id: 2, status: 'completed' })], []).isMerged).toBe(true)

  const closed = eventsOf([pr({ status: 'completed' }), pr({ id: 2, status: 'abandoned' })], [])

  expect([closed.isMerged, closed.abandoned.map(one => one.id)]).toEqual([false, [2]])
})

test('the band says what the watch is doing, and hides without one', async () => {
  const clock = (ms: number) => `t${ms}`
  const prs = [{ id: 1, repo: 'web', url: 'u', parts: [{ text: 'CI failed', tone: 'warning' as const }], pending: 0, isBusy: false, needsWork: true }]

  expect(bandOf(emptyLive(), 5, clock)).toBeNull()
  expect(bandOf({ ...emptyLive(), isOn: true }, 5, clock)?.header).toBe('checking… · Auto-fix off')
  expect(bandOf({ ...emptyLive(), isOn: true, checkedAt: 0, prs }, 5, clock)).toMatchObject({
    tone: 'warning',
    header: '1 PR · 1 needs attention · checked t0 · Auto-fix off',
    canFix: true,
    prs: [{ id: 1, tone: 'warning' }],
  })
  expect(bandOf({ ...emptyLive(), isOn: true, checkedAt: 0, error: 'az: not logged in' }, 5, clock)?.tone).toBe('error')
  expect(bandOf({ ...emptyLive(), isOn: true, ending: 'merged', prs }, 5, clock)).toMatchObject({ header: 'all merged · filed under Done', canFix: false })
})

test('the row is drawn only while it is needed, unless set to always or asked for', async () => {
  const line = { ...prLineOf(pr()), needsWork: false }
  const quiet = { ...emptyLive(), isOn: true, checkedAt: 5, prs: [line] }

  expect(isRowShown(quiet, 'when needed')).toBe(false)
  expect(isRowShown(quiet, 'always')).toBe(true)
  expect(isRowShown({ ...quiet, isPinned: true }, 'when needed')).toBe(true)
  expect(isRowShown({ ...quiet, error: 'az' }, 'when needed')).toBe(true)
  expect(isRowShown({ ...quiet, ending: 'merged' }, 'when needed')).toBe(true)
  expect(isRowShown({ ...quiet, lastWake: { at: 5, what: 'x' } }, 'when needed')).toBe(true)
  expect(isRowShown({ ...quiet, lastWake: { at: 4, what: 'x' } }, 'when needed')).toBe(false)

  const thread = { id: 1, lastCommentId: 1, author: 'Dana', text: 'x', file: null, line: null }

  expect(prLineOf(pr({ threadCounts: { active: 1 } })).needsWork).toBe(false)
  expect(prLineOf(pr({ threads: [thread], threadCounts: { active: 1 } })).needsWork).toBe(true)
  expect(prLineOf(pr({ hasConflicts: true })).needsWork).toBe(true)
  expect(prLineOf(pr({ hasConflicts: true, status: 'completed' })).needsWork).toBe(false)
})

test('settings fall back to their defaults', async () => {
  expect(settingsOf({})).toEqual({ pollMinutes: 5, autoFix: false, reviewComments: '', waitingSection: '', attentionSection: '', doneSection: '', instructions: '', bandPosition: 'top', azPython: '', boardMoves: '', pbiFromPrs: false, showRow: 'when needed' })
  expect(settingsOf({ bandPosition: 'sideways' }).bandPosition).toBe('top')
  expect(settingsOf({ instructions: [' a ', '', 'b'] }).instructions).toBe('a\nb')
  expect(settingsOf({ instructions: 'one' }).instructions).toBe('one')
  expect(settingsOf({ pollMinutes: 0, waitingSection: ' Waiting ', autoFix: true })).toMatchObject({ pollMinutes: 5, waitingSection: 'Waiting', autoFix: true })
})

test("the band row goes first or last, other plugins' rows keeping their order", async () => {
  const rows = [{ plugin: 'a' }, { plugin: 'ado-pr-watch@local-mods' }, { plugin: 'b' }]

  expect(orderRows(rows, 'top').map(row => row.plugin)).toEqual(['ado-pr-watch@local-mods', 'a', 'b'])
  expect(orderRows(rows, 'bottom').map(row => row.plugin)).toEqual(['a', 'b', 'ado-pr-watch@local-mods'])
  expect(orderRows(rows, 'loaded')).toEqual(rows)
})

test('az errors say what to do', async () => {
  expect(azErrorOf('WARNING: x\nERROR: Please run `az login` to setup account.')).toBe('Not signed in to Azure DevOps: run `az login` (or `az devops login` with a PAT).')
  expect(azErrorOf("ERROR: 'repos' is misspelled or not recognized by the system.")).toBe('The azure-devops extension is missing: run `az extension add --name azure-devops`.')
  expect(azErrorOf('ERROR: TF401180: The requested pull request was not found.')).toBe('TF401180: The requested pull request was not found.')
})

test('how to reply and set statuses comes from the setting, as written', async () => {
  const items = [{ pr: pr({ id: 7 }), thread: { id: 3, lastCommentId: 1, author: 'Dana', text: 'x', file: null, line: null } }]

  expect(threadsPrompt(items, false, 'Resolved (fixed) on a thread you fixed.')).toContain('Replies and statuses: Resolved (fixed) on a thread you fixed.')
  expect(threadsPrompt(items, false, '')).toContain("Leave each thread's status as it is.")
})

test('the band counts review threads by status, people\'s threads only', async () => {
  const thread = (status: string, extra = {}) => ({ status, comments: [{ id: 1, content: 'c' }], ...extra })
  const counts = threadCountsOf([
    thread('active'),
    thread('pending'),
    thread('fixed'),
    thread('fixed'),
    thread('wontFix'),
    thread('active', { properties: { CodeReviewThreadType: 'VoteUpdate' } }),
    thread('active', { isDeleted: true }),
  ])

  expect(counts).toEqual({ active: 1, pending: 1, fixed: 2, wontFix: 1 })
  const queued = prLineOf(pr({ ci: [{ name: 'Web build', state: 'queued', buildId: 1 }] }))

  expect([queued.parts, queued.isBusy, lineTone(queued.parts, queued.isBusy)]).toEqual([[{ text: 'Web build queued', tone: null }], true, 'suggestion'])
  expect(prLineOf(pr({ ci: [{ name: 'CI', state: 'running', buildId: 1 }], threadCounts: counts })).parts).toEqual([
    { text: 'CI running', tone: null },
    { text: '1 active', tone: 'warning' },
    { text: '1 pending', tone: 'suggestion' },
    { text: '2 resolved', tone: 'success' },
    { text: "1 won't fix", tone: null },
  ])

  const waiting = [{ id: 1, repo: 'web', url: 'u', parts: [{ text: '1 pending', tone: 'suggestion' as const }], pending: 1, isBusy: false, needsWork: false }]

  expect(bandOf({ ...emptyLive(), isOn: true, checkedAt: 0, prs: waiting }, 5, ms => `t${ms}`)).toMatchObject({
    tone: 'suggestion',
    header: '1 PR · 1 pending on reviewer · checked t0 · Auto-fix off',
  })
})

const task = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 7,
  type: 'Task',
  title: 'Do it',
  state: 'In Progress',
  activity: 'Development',
  assignedTo: 'me',
  changedBy: '',
  parentId: 1,
  childIds: [],
  completed: 8,
  original: 10,
  remaining: null,
  project: 'Shop',
  url: 'w7',
  ...over,
})

test('a work item comes from its URL or, with PRs watched, its id', async () => {
  expect(workRefOf('https://dev.azure.com/org/Shop/_workitems/edit/1204', null)).toEqual({ orgUrl: 'https://dev.azure.com/org', id: 1204, pbiId: null, taskId: null, taskState: null })
  expect(workRefOf('#1204', 'https://dev.azure.com/org')?.id).toBe(1204)
  expect(workRefOf('1204', null)).toBeNull()
  expect(workRefOf('https://dev.azure.com/org/Shop/_git/web/pullrequest/1', null)).toBeNull()
})

test('a work item reads its parent, children and hours', async () => {
  const item = workItemOf(
    {
      id: 7,
      fields: { 'System.WorkItemType': 'Task', 'System.State': 'Code Review', 'System.TeamProject': 'Shop', 'System.AssignedTo': { id: 'me' }, 'Microsoft.VSTS.Scheduling.CompletedWork': 3 },
      relations: [
        { rel: 'System.LinkTypes.Hierarchy-Reverse', url: 'https://dev.azure.com/org/_apis/wit/workItems/1' },
        { rel: 'ArtifactLink', url: 'vstfs:///Git/PullRequestId/x' },
      ],
    },
    'https://dev.azure.com/org',
  )

  expect(item).toMatchObject({ id: 7, state: 'Code Review', assignedTo: 'me', parentId: 1, childIds: [], completed: 3, original: null, url: 'https://dev.azure.com/org/Shop/_workitems/edit/7' })
})

test("the person's task: linked to a PR first, else theirs and not a testing one", async () => {
  const dev = task({ id: 7 })
  const qa = task({ id: 8, activity: 'Testing' })
  const other = task({ id: 9, assignedTo: 'someone' })

  expect(pickTask([qa, other, dev], [9], ['me'])?.id).toBe(9)
  expect(pickTask([qa, other, dev], [], ['me'])?.id).toBe(7)
  expect(pickTask([qa, other], [], ['me'])?.id).toBe(8)
  expect(pickTask([task({ id: 5, type: 'Bug' })], [5], ['me'])).toBeNull()
})

test("the band leads with the task's state and puts the PBI and the task in one row", async () => {
  const pbi = task({ id: 1, type: 'Product Backlog Item', title: 'Customer list', state: 'Committed', url: 'w1' })
  const work = workLineOf(pbi, task({ state: 'Code Review' }), 'InProgress')

  expect(work).toEqual({ pbi: { id: 1, url: 'w1', state: 'Committed' }, task: { id: 7, label: 'Dev', url: 'w7', state: 'Code Review' }, tone: 'suggestion' })
  expect(bandOf({ ...emptyLive(), isOn: true, checkedAt: 0, work }, 5, ms => `t${ms}`)?.header).toBe('Dev Code Review · 0 PRs · checked t0 · Auto-fix off')
  expect(bandOf({ ...emptyLive(), isOn: true, checkedAt: 0, work, lastMove: { at: 1, what: 'Moved Dev 7 to Done' } }, 5, ms => `t${ms}`)?.move).toBe('Moved Dev 7 to Done at t1')
})

test('board moves go to Claude only with rules and a task, and change nothing but the state', async () => {
  const work = { pbi: task({ id: 1, type: 'Product Backlog Item' }), task: task(), states: ['In Progress', 'Ready For Testing'] }

  expect(boardMovesPrompt(work, 'all PRs are merged', false, '')).toBe('')
  expect(boardMovesPrompt({ ...work, task: null }, 'all PRs are merged', false, 'Merged: Done.')).toBe('')

  const prompt = boardMovesPrompt(work, 'all PRs are merged', false, 'Merged: Ready For Testing.')

  expect(prompt).toContain('Its states: In Progress, Ready For Testing.')
  expect(prompt).toContain("The user's rules: Merged: Ready For Testing.")
  expect(prompt).toContain('set_task_state')
  expect(prompt).toContain('ask first')
  expect(boardMovesPrompt(work, 'x', true, 'r')).toContain('without asking')
})
