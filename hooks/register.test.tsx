import { expect, mock, test } from 'claude-code/testing'

const TOOL = 'mcp__side-show__panel'
const PANE = {
  plugin: 'side-show',
  component: 'Pane',
  requestId: 'side-show',
  props: {
    title: 'Side show',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const V1 = '| # | File | Status |\n|---|---|---|\n| 1 | a.cs | open |\n| 2 | b.cs | open |'
const V2 = '| # | File | Status |\n|---|------|---|\n| 1 | a.cs | open |\n| 2 | b.cs | solved |'

function engine(on: any, log: { scrolls: any[]; submits: any[]; toasts: any[]; opens: number }, deny?: string) {
  const clock = mock.clock(on)
  on('command.register', () => ({ value: { command: 'ss' } }))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('ui.open', () => (log.opens++, { value: { isPlaced: true } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.messages', () => ({ value: [
    { role: 'user', text: 'earlier', toolUses: [], uuid: 'row-0' },
    { role: 'assistant', text: 'Not this reply.', toolUses: [], uuid: 'a0' },
    { role: 'user', text: 'remember the table', toolUses: [], uuid: 'row-1' },
    { role: 'assistant', text: 'Saving it.', toolUses: [], uuid: 'a1' },
    { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 't', text: 'ok' }], uuid: 'r1' },
    { role: 'assistant', text: 'It is saved.', toolUses: [], uuid: 'a2' },
    { role: 'user', text: 'something else', toolUses: [], uuid: 'row-2' },
    { role: 'assistant', text: 'Another topic.', toolUses: [], uuid: 'a3' },
  ] }))
  on('ui.scroll', { plugin: '*' }, (_: any, e: any) => (log.scrolls.push(e), { value: deny ? { deny } : {} }))
  on('ui.toast', (_: any, e: any) => (log.toasts.push(e), { value: undefined }))
  on('prompt.submit', (_: any, e: any) => (log.submits.push(e), { text: e.text, context: e.context }))

  return clock
}

const fresh = () => ({ scrolls: [] as any[], submits: [] as any[], toasts: [] as any[], opens: 0 })

test('/ss sends its words to Claude, with what is remembered', async ($: any, on: any) => {
  const log = fresh()
  const clock = engine(on, log)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ran = await $.command.run({ command: 'ss', args: 'remember the table' })
  expect(ran.context[0]).toContain('Nothing is remembered yet')
  await clock.advance(100)
  expect(log.submits.length).toBe(1)
  expect(log.submits[0].text).toBe('remember the table')
})

test('a save makes a chain, blames the changed line, on every surface', async ($: any, on: any) => {
  const log = fresh()
  engine(on, log)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'ss', args: 'remember the table' })
  const first = await $.tool.call({ tool: TOOL, action: 'save', title: 'Review table', content: V1 })
  expect(String(first.result)).toContain('review-table')
  await $.prompt.submit({ text: 'put #2 as solved after completing', wait: false, origin: { kind: 'composer' } })
  expect(log.submits.at(-1).context.join()).toContain('review-table')
  const second = await $.tool.call({ tool: TOOL, action: 'save', id: 'review-table', content: V2 })
  expect(String(second.result)).toContain('version 2')
  // Saving the same content again adds nothing.
  const same = await $.tool.call({ tool: TOOL, action: 'save', id: 'review-table', content: V2 })
  expect(String(same.result)).toContain('version 2')

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /v2 ▎ 2 │ b\.cs │ solved/ })) !== undefined).toBe(true)
    expect((await ui.find({ type: 'Text', text: /v1 ▎ 1 │ a\.cs │ open/ })) !== undefined).toBe(true)
    await ui.unmount()
  }
})

test('dot folds, removed lines show, restore adds a version', async ($: any, on: any) => {
  const log = fresh()
  engine(on, log)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, action: 'save', title: 'T', content: V1 })
  await $.tool.call({ tool: TOOL, action: 'save', id: 't', content: V2 })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // After an update the history stays in view: v1 folded to its line, v2 open.
  const dot = async (n: number) => (await ui.find({ key: `dot:t@${n}` }))?.text
  expect(await dot(1)).toContain('●')
  expect((await ui.find({ key: 'go:t@1' })) !== undefined).toBe(true)
  expect(await ui.find({ key: 'restore:t@1' })).toBe(undefined)
  expect(await dot(2)).toContain('○')
  await ui.press({ key: 'dot:t@1' })
  expect((await ui.find({ key: 'restore:t@1' })) !== undefined).toBe(true)
  await ui.press({ key: 'dot:t@1' })
  expect(await ui.find({ key: 'restore:t@1' })).toBe(undefined)
  await ui.press({ key: 'dot:t@2' })
  expect(await ui.find({ key: 'copy:t@2' })).toBe(undefined)
  await ui.press({ key: 'dot:t@2' })
  await ui.press({ key: 'dot:t@1' })
  await ui.press({ key: 'diff:t@2' })
  expect((await ui.find({ key: 'diff:t@2' }))?.text).toContain('Hide removed')
  await ui.press({ key: 'restore:t@1' })
  expect(await dot(2)).toContain('●')
  expect(await dot(3)).toContain('○')
  expect((await ui.find({ key: 'dot:t@3' })) !== undefined).toBe(true)
  await $.prompt.submit({ text: 'go on', wait: false, origin: { kind: 'composer' } })
  expect(log.submits.at(-1).context.join()).toContain('| 2 | b.cs | open |')
  await ui.unmount()
})

test('go to that prompt shows the prompt and its whole reply when the chat cannot scroll', async ($: any, on: any) => {
  const log = fresh()
  engine(on, log, 'none scrolls')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'ss', args: 'remember the table' })
  await $.tool.call({ tool: TOOL, action: 'save', title: 'T', content: V1 })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'go:t@1' })
  expect(log.toasts.length).toBe(0)
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('Saving it.\n\nIt is saved.')
  expect((await ui.find({ type: 'Text', text: /can't be scrolled/ })) !== undefined).toBe(true)
  // The same button closes it, and opens it again.
  await ui.press({ key: 'go:t@1' })
  expect(await ui.find({ type: 'Markdown' })).toBe(undefined)
  await ui.press({ key: 'go:t@1' })
  expect((await ui.find({ type: 'Markdown' })) !== undefined).toBe(true)
  await ui.unmount()
})

test('forget removes, an unknown id is refused', async ($: any, on: any) => {
  engine(on, fresh())
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, action: 'save', title: 'T', content: V1 })
  const bad = await $.tool.call({ tool: TOOL, action: 'save', id: 'nope', content: V1 })
  expect(JSON.stringify(bad)).toContain('No remembered item')
  await $.tool.call({ tool: TOOL, action: 'forget', id: 't' })
  const left = await $.tool.call({ tool: TOOL, action: 'read' })
  expect(String(left.result)).toContain('Nothing is remembered')
})

test('copy puts that version on the clipboard as Markdown, or says it failed', async ($: any, on: any) => {
  const log = fresh()
  engine(on, log)
  const copies: any[] = []
  let isCopied = true
  on('ui.copy', (_: any, e: any) => {
    copies.push(e)
    return { value: isCopied ? { isCopied } : { isCopied, reason: 'no-clipboard' } }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, action: 'save', title: 'T', content: V1 })
  await $.tool.call({ tool: TOOL, action: 'save', id: 't', content: V2 })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'dot:t@1' })
  await ui.press({ key: 'copy:t@1' })
  expect(copies[0].text).toBe(V1)
  expect(copies[0].surface).toBe('desktop')
  expect(JSON.stringify(log.toasts.at(-1))).toContain('as Markdown')
  isCopied = false
  await ui.press({ key: 'copy:t@2' })
  expect(copies[1].text).toBe(V2)
  expect(JSON.stringify(log.toasts.at(-1))).toContain("Couldn't copy")
  await ui.unmount()
})

test('a struck row is drawn struck through, without its marks', async ($: any, on: any) => {
  engine(on, fresh())
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, action: 'save', title: 'T', content: '| # | Task |\n|---|---|\n| 1 | open one |\n| ~~2~~ | ~~done one~~ |' })
  await $.tool.call({ tool: TOOL, action: 'save', title: 'L', content: '- [ ] open two\n- [x] ~~done two~~' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const [text, isStruck] of [['2 │ done one', true], ['1 │ open one', false], ['- ☑ done two', true], ['- ☐ open two', false]] as const) {
    const found = await ui.find({ type: 'Text', text: new RegExp(`^${text.replace(/[-]/g, '\\-')}`) })
    expect(found?.text.trimEnd()).toBe(text)
    expect(found?.props.strikethrough).toBe(isStruck)
  }
  await ui.unmount()
})

test('asking for the panel in plain words opens it, and nothing else does', async ($: any, on: any) => {
  const log = fresh()
  engine(on, log)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const say = (text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
  const asks = ['ss show', 'show ss', 'show side show', 'Show the side-show panel.', 'show remember panel', 'open my remembered items', 'can you show me the sideshow please?']
  for (const text of asks) expect((await say(text)).drop).toBe('Side show opened.')
  expect(log.opens).toBe(asks.length)
  expect(log.submits.length).toBe(0)
  const others = ['show the table', 'remember to show the panel title in blue', 'show side show code and fix the bug', 'see remembered table #2', 'view the ss file']
  for (const text of others) expect((await say(text)).drop).toBe(undefined)
  expect(log.submits.length).toBe(others.length)
  expect(log.opens).toBe(asks.length)
  await $.command.run({ command: 'ss', args: 'show' })
  await $.tool.call({ tool: TOOL, action: 'show' })
  expect(log.opens).toBe(asks.length + 2)
  expect(log.submits.length).toBe(others.length)
})

test('the label is the person\'s own words, without the app\'s hidden text', async ($: any, on: any) => {
  const log = fresh()
  engine(on, log, 'none scrolls')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const hidden = '<system-reminder>\nThe user started here.\n</system-reminder>'
  const send = (text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
  await send(`${hidden}\n${hidden}\nremember the table\n${hidden}`)
  // What Claude is sent stays whole.
  expect(log.submits.at(-1).text).toContain('The user started here.')
  await $.tool.call({ tool: TOOL, action: 'save', title: 'T', content: V1 })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^[\d/]+ - [\d:]+ +remember the table$/ })) !== undefined).toBe(true)
  expect(await ui.find({ type: 'Text', text: /system-reminder|started here/ })).toBe(undefined)
  // The row is still found, so the button still has a prompt to go to.
  await ui.press({ key: 'go:t@1' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('Saving it.\n\nIt is saved.')
  // Asking for the panel works as a chat's first prompt too.
  const before = log.submits.length
  await send(`${hidden}\nshow side show`)
  expect(log.submits.length).toBe(before)
})
