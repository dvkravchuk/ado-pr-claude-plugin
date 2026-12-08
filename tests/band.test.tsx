import { expect, mock, test } from 'claude-code/testing'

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

test('the band shows the watch, folds, and links each PR, on every surface', async ($, on) => {
  const clock = mock.clock(on)
  const store = new Map<string, unknown>()

  on('session.id', () => ({ value: 's1' }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('tool.register', () => ({ value: undefined }))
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
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('tool.register', () => ({ value: undefined }))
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
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('tool.register', () => ({ value: undefined }))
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
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('tool.register', () => ({ value: undefined }))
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
    on('store.get', (_, e) => ({ value: store.get(e.key) }))
    on('store.set', (_, e) => {
      store.set(e.key, e.value)

      return { value: undefined }
    })
    on('tool.register', () => ({ value: undefined }))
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
