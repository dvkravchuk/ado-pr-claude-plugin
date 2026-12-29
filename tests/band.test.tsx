import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

/** The mocked store, with what the plugin writes to it also kept in `saved` for the test to read. */
function keepStore(on: On, saved: Map<string, unknown>, entries: Record<string, unknown> = {}) {
  on('store.set', (_, e, next) => {
    saved.set(e.key, e.value)

    return next(e)
  })
  mock.store(on, entries)
}

const URL = 'https://dev.azure.com/contoso/Shop/_git/web/pullrequest/123'

const AZ: [RegExp, unknown][] = [
  [/repos pr show/, {
    status: 'active',
    title: 'Add search',
    repository: { id: 'r1', name: 'web', project: { name: 'Shop' }, webUrl: 'https://dev.azure.com/contoso/Shop/_git/web' },
    targetRefName: 'refs/heads/development',
    lastMergeSourceCommit: { commitId: 'a1' },
    mergeStatus: 'succeeded',
    createdBy: { id: 'me' },
  }],
  [/repos pr policy list/, [{ status: 'running', configuration: { type: { displayName: 'Build' }, settings: { displayName: 'CI' } }, context: { buildId: 9 } }]],
  [/devops invoke/, { value: [] }],
]

const BAND = { plugin: 'ado-pr-watch', component: 'AbovePrompt' } as const

test('the band shows the watch, folds, and links each PR, on every surface', { options: { showRow: 'always' } }, async ($, on) => {
  const clock = mock.clock(on)
  const store = new Map<string, unknown>()

  on('session.id', () => ({ value: 's1' }))
  keepStore(on, store)
  on('tool.register', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const runs: string[] = []

  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    const found = AZ.find(([pattern]) => pattern.test(line))

    runs.push(line)

    return { value: { exitCode: 0, stdout: JSON.stringify(found?.[1] ?? null), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', () => ({ result: '[]', text: '[]' }))

  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__ado-pr-watch__watch_pull_requests', urls: [URL] })
  await clock.advance(10)

  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface, props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, bodyRows: 19 }, view: {} } })

    expect((await ui.find({ type: 'Text', text: /PR watch/ }))?.text).toBe('PR watch')
    const header = async () => (await ui.find({ type: 'Text', text: /1 PR/ }))?.text

    expect(await header()).toMatch(/^1 PR · checked \d\d:\d\d · Auto-fix off$/)
    expect(await ui.find({ type: 'Link' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', key: 'autofix' })).toBeUndefined()

    const folded = await header()

    await ui.press({ key: 'toggle' })
    const link = await ui.find({ type: 'Link' })

    expect(await header()).toBe(folded)
    expect((link?.props as { href?: string } | undefined)?.href).toBe(URL)
    expect((await ui.find({ type: 'Text', text: /CI running/ }))?.text).toBe('CI running')

    await ui.press({ key: 'autofix' })
    expect(await header()).toMatch(/Auto-fix on$/)
    expect((store.get('watch:s1') as { autoFix: boolean }).autoFix).toBe(true)

    await ui.press({ key: 'autofix' })
    expect(await header()).toMatch(/Auto-fix off$/)

    const reads = runs.length

    await ui.press({ key: 'refresh' })
    await clock.advance(1)
    expect(runs.length).toBeGreaterThan(reads)

    await ui.press({ key: 'toggle' })
    await ui.unmount()
  }
})

test(
  'the settings pick the sidebar sections and add their instructions to the wake-up',
  { options: { pollMinutes: 10, autoFix: true, waitingSection: 'Waiting', attentionSection: 'Needs me', instructions: 'Follow my team flow.' } },
  async ($, on) => {
  const clock = mock.clock(on)
  const store = new Map<string, unknown>()
  const moves: string[] = []
  const prompts: string[] = []
  const sections = [
    { id: 'w', kind: 'manual', name: 'Waiting' },
    { id: 'a', kind: 'manual', name: 'Needs me' },
  ]
  const comment = { id: 5, status: 'active', comments: [{ id: 1, author: { id: 'rev', displayName: 'Reviewer' }, content: 'Rename this', commentType: 'text' }] }

  on('session.id', () => ({ value: 's1' }))
  keepStore(on, store)
  on('tool.register', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    const found = /devops invoke/.test(line) ? { value: [comment] } : AZ.find(([pattern]) => pattern.test(line))?.[1]

    return { value: { exitCode: 0, stdout: JSON.stringify(found ?? null), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', (_, e) => {
    const call = e as unknown as { tool: string; section_id?: string }

    if (call.tool === 'mcp__ccd_sidebar__move_sessions') {
      moves.push(String(call.section_id))
    }

    const text = call.tool === 'mcp__ccd_sidebar__list_sections' ? JSON.stringify(sections) : 'ok'

    return { result: text, text }
  })
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)

    return { text: e.text }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const called = await $.tool.call({ tool: 'mcp__ado-pr-watch__watch_pull_requests', urls: [URL] })
  await clock.advance(10)

  expect((called as { result?: string }).result).toBe('Watching !123 every 10 min, Auto-fix on. This session is filed under Waiting.')
  expect(moves).toEqual(['w', 'a'])
  expect(prompts[0]).toContain('- !123 web: 1 thread from Reviewer (5)')
  expect(prompts[0]).not.toContain('Rename this')
  expect(prompts[0]).toContain('Replies and statuses: Reply in one or two sentences')
  expect(prompts[0]).toContain('Auto-fix is on')
  expect(prompts[0]).toContain('without asking')
  expect(prompts[0]?.endsWith('Follow my team flow.')).toBe(true)

  const status = (await $.tool.call({ tool: 'mcp__ado-pr-watch__pull_request_status', pr: 123 })) as { result?: string }

  expect(JSON.parse(String(status.result)).prs[0].threadsAwaitingReply[0]).toMatchObject({ id: 5, author: 'Reviewer', text: 'Rename this' })
  },
)

test('on Windows the Azure CLI starts through its bundled python', async ($, on) => {
  const clock = mock.clock(on)
  const store = new Map<string, unknown>()
  const argvs: string[][] = []
  const python = 'C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\python.exe'

  on('session.id', () => ({ value: 's1' }))
  keepStore(on, store)
  on('tool.register', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => ({ value: ({ OS: 'Windows_NT', ProgramFiles: 'C:\\Program Files' } as Record<string, string>)[e.name] }))
  // A test runs on macOS, where a Windows path is resolved against the plugin's folder.
  on('fs.exists', (_, e) => ({ value: e.path.endsWith(python) }))
  on('process.run', (_, e) => {
    argvs.push([...e.argv])
    const line = e.argv.join(' ')
    const found = AZ.find(([pattern]) => pattern.test(line))?.[1]

    return { value: { exitCode: 0, stdout: JSON.stringify(found ?? null), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', () => ({ result: '[]', text: '[]' }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__ado-pr-watch__watch_pull_requests', urls: [URL] })
  await clock.advance(10)

  expect(argvs[0]?.slice(0, 5)).toEqual([python, '-X', 'utf8', '-IBm', 'azure.cli'])
  expect(argvs[0]?.[5]).toBe('repos')
})

test('replies and statuses go out through az, thread by thread', async ($, on) => {
  const clock = mock.clock(on)
  const store = new Map<string, unknown>()
  const writes: string[] = []
  const bodies = new Map<string, string>()

  on('session.id', () => ({ value: 's1' }))
  keepStore(on, store)
  on('tool.register', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => ({ value: e.name === 'TMPDIR' ? '/scratch' : undefined }))
  on('fs.write', (_, e) => {
    bodies.set(String(e.path).split('/').pop() ?? '', e.text)

    return { value: undefined }
  })
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    const found = AZ.find(([pattern]) => pattern.test(line))?.[1]

    if (line.includes('--http-method')) {
      writes.push(line.replace(/.*--resource (\S+).*threadId=(\d+).*--http-method (\S+) --in-file \S*\/(\S+).*/, '$3 $1 $2 $4'))
    }

    return { value: { exitCode: 0, stdout: JSON.stringify(found ?? null), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', () => ({ result: '[]', text: '[]' }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__ado-pr-watch__watch_pull_requests', urls: [URL] })
  await clock.advance(10)

  const unknown = await $.tool.call({ tool: 'mcp__ado-pr-watch__reply_to_threads', pr: 123, threads: [{ id: 5, status: 'Done' }] })

  expect(JSON.stringify(unknown)).toContain('Unknown status')
  expect(writes).toEqual([])

  const done = (await $.tool.call({
    tool: 'mcp__ado-pr-watch__reply_to_threads',
    pr: 123,
    threads: [
      { id: 5, reply: 'Renamed it.', status: "Won't fix" },
      { id: 6, reply: 'Before or after tax?' },
    ],
  })) as { result?: string }

  expect(done.result).toBe('!123: thread 5: replied, status wontFix; thread 6: replied, status left as it was')
  expect(writes).toEqual([
    'POST pullRequestThreadComments 5 reply-123-5.json',
    'PATCH pullRequestThreads 5 status-123-5.json',
    'POST pullRequestThreadComments 6 reply-123-6.json',
  ])
  expect(JSON.parse(bodies.get('status-123-5.json') ?? '{}')).toEqual({ status: 'wontFix' })
  expect(JSON.parse(bodies.get('reply-123-6.json') ?? '{}')).toEqual({ content: 'Before or after tax?', parentCommentId: 1, commentType: 1 })
})

test(
  'once every PR is merged, Claude is woken with the instructions and the session goes to Done',
  { options: { waitingSection: 'Waiting', doneSection: 'Shipped', instructions: 'Stop the stack.' } },
  async ($, on) => {
    const clock = mock.clock(on)
    const store = new Map<string, unknown>()
    const moves: string[] = []
    const prompts: string[] = []
    const sections = [
      { id: 'w', kind: 'manual', name: 'Waiting' },
      { id: 'd', kind: 'manual', name: 'Shipped' },
    ]

    on('session.id', () => ({ value: 's1' }))
    keepStore(on, store)
    on('tool.register', () => ({ value: undefined }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('process.run', (_, e) => {
      const line = e.argv.join(' ')
      const shown = AZ.find(([pattern]) => pattern.test(line))?.[1] as Record<string, unknown> | undefined
      const found = /repos pr show/.test(line) ? { ...shown, status: 'completed' } : shown

      return { value: { exitCode: 0, stdout: JSON.stringify(found ?? null), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    on('tool.call', (_, e) => {
      const call = e as unknown as { tool: string; section_id?: string }

      if (call.tool === 'mcp__ccd_sidebar__move_sessions') {
        moves.push(String(call.section_id))
      }

      const text = call.tool === 'mcp__ccd_sidebar__list_sections' ? JSON.stringify(sections) : 'ok'

      return { result: text, text }
    })
    on('prompt.submit', (_, e) => {
      prompts.push(e.text)

      return { text: e.text }
    })

    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.tool.call({ tool: 'mcp__ado-pr-watch__watch_pull_requests', urls: [URL] })
    await clock.advance(10)

    expect(moves).toEqual(['w', 'd'])
    expect(prompts).toEqual([
      'All watched pull requests are merged: PR !123 "Add search" (web). The watch has stopped and this session is filed under Shipped.\n\nStop the stack.',
    ])
  },
)

test(
  'the PBI and the Dev task share a row without title or hours, the header leads with the task, and only its state is ever set',
  { options: { boardMoves: 'All merged: Ready For Testing.', showRow: 'always' } },
  async ($, on) => {
    const clock = mock.clock(on)
    const store = new Map<string, unknown>()
    const runs: string[] = []
    const prompts: string[] = []
    let devState = 'Code Review'
    let changedBy = 'Me'

    const item = (id: number, fields: Record<string, unknown>, relations: { rel: string; id: number }[] = []) => ({
      id,
      fields: { 'System.TeamProject': 'Shop', ...fields },
      relations: relations.map(one => ({ rel: one.rel, url: `https://dev.azure.com/contoso/_apis/wit/workItems/${one.id}` })),
      _links: { html: { href: `https://dev.azure.com/contoso/Shop/_workitems/edit/${id}` } },
    })
    const pbi = () =>
      item(1204, { 'System.WorkItemType': 'Product Backlog Item', 'System.Title': 'Customer list redesign', 'System.State': 'In Progress' }, [
        { rel: 'System.LinkTypes.Hierarchy-Forward', id: 1207 },
        { rel: 'System.LinkTypes.Hierarchy-Forward', id: 1208 },
      ])
    const dev = () =>
      item(
        1207,
        {
          'System.WorkItemType': 'Task',
          'System.Title': 'Customer list',
          'System.State': devState,
          'System.AssignedTo': { id: 'me' },
          'System.ChangedBy': { displayName: changedBy },
          'Microsoft.VSTS.Common.Activity': 'Development',
          'Microsoft.VSTS.Scheduling.CompletedWork': 8,
          'Microsoft.VSTS.Scheduling.OriginalEstimate': 10,
        },
        [{ rel: 'System.LinkTypes.Hierarchy-Reverse', id: 1204 }],
      )
    const qa = () =>
      item(1208, { 'System.WorkItemType': 'Task', 'System.Title': 'Test it', 'System.State': 'To Do', 'System.AssignedTo': { id: 'qa' }, 'Microsoft.VSTS.Common.Activity': 'Testing' }, [
        { rel: 'System.LinkTypes.Hierarchy-Reverse', id: 1204 },
      ])
    const states = { value: ['In Progress', 'Code Review', 'Rework Required', 'Ready For Testing'].map(name => ({ name, category: 'InProgress' })) }

    const answer = (line: string): unknown => {
      if (/boards work-item update/.test(line)) {
        devState = /--state (.+?) --only-show-errors/.exec(line)?.[1] ?? devState

        return dev()
      }
      if (/boards work-item show/.test(line)) {
        return /--id 1204\b/.test(line) ? pbi() : /--id 1207\b/.test(line) ? dev() : qa()
      }
      if (/repos pr work-item list/.test(line)) {
        return [{ id: 1207 }]
      }
      if (/workItemTypeStates/.test(line)) {
        return states
      }

      return AZ.find(([pattern]) => pattern.test(line))?.[1] ?? null
    }

    on('session.id', () => ({ value: 's1' }))
    keepStore(on, store)
    on('tool.register', () => ({ value: undefined }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('process.run', (_, e) => {
      const line = e.argv.join(' ')

      runs.push(line)

      return { value: { exitCode: 0, stdout: JSON.stringify(answer(line)), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    on('tool.call', () => ({ result: '[]', text: '[]' }))
    on('prompt.submit', (_, e) => {
      prompts.push(e.text)

      return { text: e.text }
    })
    on('ui.render', ($, e) => {
      const { Text } = $.ui.resolve(e)

      return <Text>engine</Text>
    })

    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const called = (await $.tool.call({ tool: 'mcp__ado-pr-watch__watch_pull_requests', urls: [URL], workItem: '1204' })) as { result?: string }

    expect(called.result).toContain('Board moves, event: the PRs are opened and watched. Dev task 1207 "Customer list" is Code Review.')
    expect(called.result).toContain("The user's rules: All merged: Ready For Testing.")
    await clock.advance(10)

    const ui = await $.ui.mount({ ...BAND, surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, bodyRows: 19 }, view: {} } })

    expect((await ui.find({ type: 'Text', text: /1 PR/ }))?.text).toMatch(/^Dev Code Review · 1 PR · checked \d\d:\d\d · Auto-fix off$/)
    await ui.press({ key: 'toggle' })
    expect(((await ui.find({ type: 'Link' }))?.props as { href?: string } | undefined)?.href).toBe('https://dev.azure.com/contoso/Shop/_workitems/edit/1204')
    expect(await ui.find({ type: 'Text', text: /Customer list redesign/ })).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /^Code Review$/ }))?.text).toBe('Code Review')
    expect(await ui.find({ type: 'Text', text: /\dh$/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /To Do/ })).toBeUndefined()

    devState = 'Rework Required'
    changedBy = 'Tester'
    await clock.advance(5 * 60_000 + 10)

    expect(prompts.at(-1)).toContain('moved from Code Review to Rework Required by Tester')
    expect(prompts.at(-1)).toContain('Board moves, event: the task was moved')

    const set = (await $.tool.call({ tool: 'mcp__ado-pr-watch__set_task_state', state: 'Ready For Testing' })) as { result?: string }
    const update = runs.find(line => /boards work-item update/.test(line)) ?? ''

    expect(set.result).toBe('Moved Dev 1207 to Ready For Testing.')
    expect(update).toContain('--id 1207 --state Ready For Testing')
    expect(update).not.toContain('--fields')
    expect((await ui.find({ type: 'Text', text: /^Moved Dev 1207/ }))?.text).toMatch(/^Moved Dev 1207 to Ready For Testing at \d\d:\d\d$/)
    await ui.unmount()
  },
)

test('a quiet watch shows no row until /pr-watch asks for it', async ($, on) => {
  const clock = mock.clock(on)

  on('session.id', () => ({ value: 's1' }))
  keepStore(on, new Map())
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')

    return { value: { exitCode: 0, stdout: JSON.stringify(AZ.find(([pattern]) => pattern.test(line))?.[1] ?? null), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', () => ({ result: '[]', text: '[]' }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await $.command.run({ command: 'pr-watch', args: '' })).text).toBe('No pull request is watched in this session.')

  await $.tool.call({ tool: 'mcp__ado-pr-watch__watch_pull_requests', urls: [URL] })
  await clock.advance(10)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, bodyRows: 19 }, view: {} } })
  const row = () => ui.find({ type: 'Text', text: /PR watch/ })

  expect(await row()).toBeUndefined()
  await $.command.run({ command: 'pr-watch', args: '' })
  expect((await row())?.text).toBe('PR watch')
  await $.command.run({ command: 'pr-watch', args: '' })
  expect(await row()).toBeUndefined()
  await ui.unmount()
})
