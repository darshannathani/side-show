import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Item, LastPrompt, Version, View } from '../types'
import { addVersion, asksForPanel, changesIn, latest, newId, ownWords, rowsOf, stamp } from './model'

const PANE = 'side-show'
const TITLE = 'Side show'
const TOOL = 'mcp__side-show__panel'
const COLORS = [
  '#4C9AFF',
  '#F0803C',
  '#A970FF',
  '#2FA97C',
  '#E5559B',
  '#C99A12',
]

const items = atom({ plugin: 'side-show', key: 'items' } as const, [], {
  shape: 'items-1',
})
const view = atom(
  { plugin: 'side-show', key: 'view' } as const,
  { folded: [], changes: [], prompts: [], opened: [], reason: '' },
  { shape: 'view-4' },
)
const prompt = atom(
  { plugin: 'side-show', key: 'prompt' } as const,
  { text: '' },
  { shape: 'prompt-1' },
)

const colorOf = (n: number) => COLORS[(n - 1) % COLORS.length]!
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const flip = ($: EngineInterface, list: Exclude<keyof View, 'reason'>, key: string) =>
  update($, view, now => ({
    ...now,
    [list]: now[list].includes(key)
      ? now[list].filter(one => one !== key)
      : [...now[list], key],
  }))

const listing = (list: readonly Item[], isWhole: boolean) =>
  list
    .map(item => {
      const last = latest(item)
      const head = `- id "${item.id}", title "${item.title}", version ${last.n}`
      const isShown = isWhole || last.restoredFrom !== undefined

      return isShown ? `${head}, current content:\n${last.content}` : head
    })
    .join('\n')

/** The transcript row of the prompt, looked up when the append was not heard. */
async function promptNow($: EngineInterface): Promise<LastPrompt> {
  const last = await read($, prompt)
  if (last.id !== undefined || last.text === '') return last
  const rows = await $.session.messages({ last: 60 })
  if (!Array.isArray(rows)) return last
  const row = rows.findLast(
    one => one.role === 'user' && one.text.includes(last.text),
  )

  return row?.uuid === undefined ? last : { ...last, id: row.uuid }
}

/** Claude's reply to each of these prompts, by the prompt's row id. */
async function repliesTo($: EngineInterface, ids: ReadonlySet<string>) {
  const replies = new Map<string, string>()
  if (ids.size === 0) return replies
  const rows = await $.session.messages({ last: 4096 }).catch(() => [])
  if (!Array.isArray(rows)) return replies
  let current: string | undefined
  for (const row of rows) {
    if (row.role === 'user') {
      const isPrompt =
        (row.toolResults ?? []).length === 0 &&
        ownWords(row.text) !== ''
      if (row.uuid !== undefined && ids.has(row.uuid)) current = row.uuid
      else if (isPrompt) current = undefined
    } else if (current !== undefined && row.text.trim() !== '') {
      const before = replies.get(current)
      replies.set(current, before ? `${before}\n\n${row.text}` : row.text)
    }
  }

  return replies
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'ss',
      description: 'Side show: remember or update a table, checklist or text',
      argumentHint: '[remember the table | update the checklist: check #2]',
    })
    await $.tool.register({
      name: 'panel',
      title: 'Side show',
      isDeferred: false,
      description: [
        "The user's side show: a side panel of tables, checklists and text remembered in this session, with every version kept.",
        'action "save" without id remembers something new (give title and content). "save" with id stores a new version of that item: content is the WHOLE updated markdown, and lines that did not change are copied exactly.',
        'action "read" returns an item\'s current content. action "forget" removes an item, only when the user asks for that. action "show" opens the panel, when the user asks to see it in any wording.',
        'Save something new only when the user asks. When an item is already remembered and a prompt changes it or finishes work it tracks, save its new version without being asked.',
        'Mark a row done only once its work is really finished and checked; with several rows, save after each one.',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['save', 'read', 'forget', 'show'] },
          id: { type: 'string', description: 'The item; leave out to create' },
          title: { type: 'string', description: 'Short name for a new item' },
          content: { type: 'string', description: 'The whole markdown' },
        },
        required: ['action'],
      },
    })

    return next(e)
  })

  on('command.run', { command: 'ss' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: TITLE })
    const text = e.args.trim()
    if (text === '' || asksForPanel(`ss ${text}`)) {
      return { text: 'Side show opened.' }
    }

    await update($, prompt, () => ({ text }))
    const list = await read($, items)
    // As the person's own turn where the engine takes it; else once this
    // command has ended, since a plain submit may not be made inside it.
    void $.prompt
      .submit({ text, asUser: true, consent: `Typed /ss ${text}`.slice(0, 4096) })
      .catch(() => {
        $.clock.after(50, () => void $.prompt.submit({ text, asUser: true }))
      })

    return {
      context: [
        `The user's next message was typed as "/ss", so it is about their side show panel. Use the ${TOOL} tool to do what it asks. "The table" or "the checklist" means the matching remembered item, or, when they ask to remember one, the latest one in this conversation.\n${
          list.length === 0
            ? 'Nothing is remembered yet.'
            : `Remembered items:\n${listing(list, true)}`
        }`,
      ],
    }
  })

  // An ordinary prompt can change a remembered item too: say what there is.
  on('prompt.submit', async ($, e, next) => {
    const isOwn = e.origin.kind === 'plugin' || e.origin.kind === 'task-notification'
    if (isOwn || e.isMeta || e.command !== undefined) return next(e)
    // Only a request to see the panel: open it, with no turn for Claude.
    const words = ownWords(e.text)
    if (asksForPanel(words) && !e.attachments?.length) {
      const opened = await $.ui.open({ id: PANE, title: TITLE })
      if (opened.isPlaced) return { drop: 'Side show opened.' }
    }
    await update($, prompt, () => ({ text: words }))
    const list = await read($, items)
    if (list.length === 0) return next(e)
    const note = `Side show panel, remembered items (${TOOL}; read one first if its content is not in view). If this prompt changes one, or finishes work it tracks, save the new version:\n${listing(list, false)}`

    return next({ ...e, context: [...(e.context ?? []), note] })
  })

  on('session.append', { door: 'prompt' }, async ($, e, next) => {
    const text = e.message.content
      .map(block => (typeof block.text === 'string' ? block.text : ''))
      .join('\n')
    if (e.agentId === undefined && !e.message.isMeta) {
      await update($, prompt, now =>
        now.text !== '' && text.includes(now.text) ? { ...now, id: e.uuid } : now,
      )
    }

    return next(e)
  })

  // Answered here, so no permission prompt: it only writes this panel's state.
  on('tool.call', { tool: TOOL }, async ($, e) => {
    const input = e as unknown as Record<string, unknown>
    const field = (name: string) =>
      typeof input[name] === 'string' ? (input[name] as string) : ''
    const action = field('action')
    const id = field('id')
    const list = await read($, items)
    const known = list.find(item => item.id === id)

    if (id !== '' && known === undefined) {
      return {
        deny: `No remembered item "${id}". Known ids: ${list.map(item => item.id).join(', ') || 'none'}.`,
      }
    }
    if (action === 'show') {
      await $.ui.open({ id: PANE, title: TITLE })

      return { result: 'The side show panel is open.' }
    }
    if (action === 'read') {
      return { result: listing(known ? [known] : list, true) || 'Nothing is remembered yet.' }
    }
    if (action === 'forget') {
      if (known === undefined) return { deny: 'forget needs an id.' }
      await update($, items, now => now.filter(item => item.id !== id), {
        lasts: 'transcript',
      })

      return { result: `Forgot "${known.title}".` }
    }
    const content = field('content').replace(/\r\n/g, '\n').trim()
    if (action !== 'save' || content === '') {
      return { deny: 'save needs the whole content as markdown.' }
    }

    const by = await promptNow($)
    const made = {
      at: await $.clock.now(),
      prompt: by.text.slice(0, 4000),
      ...(by.id === undefined ? {} : { promptId: by.id }),
      content,
    }
    const title = oneLine(field('title')) || known?.title || 'Remembered'
    const target = known?.id ?? newId(title, list)
    const now = await update(
      $,
      items,
      all =>
        all.some(item => item.id === target)
          ? all.map(item => (item.id === target ? addVersion(item, made) : item))
          : [...all, addVersion({ id: target, title, versions: [] }, made)],
      { lasts: 'transcript' },
    )
    if (known === undefined) void $.ui.open({ id: PANE, title: TITLE })
    const saved = now.find(item => item.id === target)

    return {
      result: `Saved "${title}" as id "${target}", version ${saved ? latest(saved).n : 1}.`,
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Markdown, Text } = $.ui.resolve(e)
    const list = await read($, items)
    const shown = await read($, view)

    if (list.length === 0) {
      return (
        <Box flexDirection="column" gap={1}>
          <Text weight="semibold">Nothing remembered yet</Text>
          <Text dimColor>Type: /ss remember the table you created</Text>
        </Box>
      )
    }
    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          {list.map(item => (
            <Text wrap="truncate-end">
              <Text color={colorOf(latest(item).n)}>● </Text>
              {item.title} v{latest(item).n}
            </Text>
          ))}
        </Box>
      )
    }

    const replies = await repliesTo(
      $,
      new Set(
        list.flatMap(item =>
          item.versions.flatMap(version =>
            version.promptId !== undefined &&
            shown.prompts.includes(`${item.id}@${version.n}`)
              ? [version.promptId]
              : [],
          ),
        ),
      ),
    )

    const jump = async (key: string, version: Version) => {
      const moved =
        version.promptId === undefined
          ? { deny: 'its row is not known' }
          : await $.ui
              .scroll({ to: { requestId: version.promptId }, block: 'start' })
              .catch((error: unknown) => ({ deny: String(error) }))
      const reason = moved.deny
      if (reason === undefined) return
      await update($, view, now => ({
        ...now,
        prompts: [...now.prompts.filter(one => one !== key), key],
        folded: now.folded.filter(one => one !== key),
        opened: [...now.opened.filter(one => one !== key), key],
        reason,
      }))
    }

    const restore = async (item: Item, version: Version) => {
      const at = await $.clock.now()
      await update(
        $,
        items,
        all =>
          all.map(one =>
            one.id === item.id
              ? addVersion(one, {
                  at,
                  prompt: `Restored v${version.n}`,
                  content: version.content,
                  restoredFrom: version.n,
                })
              : one,
          ),
        { lasts: 'transcript' },
      )
    }

    const entry = (item: Item, version: Version, at: number) => {
      const key = `${item.id}@${version.n}`
      const before = item.versions[at - 1]
      const isLast = at === item.versions.length - 1
      // Earlier versions keep their line in the timeline, folded until clicked.
      const isFolded = isLast
        ? shown.folded.includes(key)
        : !shown.opened.includes(key)
      const isDiff = shown.changes.includes(key) && before !== undefined
      const isPromptShown = shown.prompts.includes(key)
      const color = colorOf(version.n)
      const reply =
        version.promptId === undefined ? undefined : replies.get(version.promptId)
      const { added, removed } = changesIn(version, before)

      return (
        <Box flexDirection="row" gap={1} alignItems="stretch">
          <Box flexDirection="column" alignItems="center" flexShrink={0}>
            <Button
              key={`dot:${key}`}
              plain
              label={`${isFolded ? 'Expand' : 'Collapse'} v${version.n}`}
              onPress={() => flip($, isLast ? 'folded' : 'opened', key)}
            >
              <Box>
                <Text color={color}>{isFolded ? '●' : '○'}</Text>
              </Box>
            </Button>
            {!isLast && (
              <Box
                flexGrow={1}
                width={e.surface === 'terminal' ? 1 : 0.25}
                backgroundColor={color}
              />
            )}
          </Box>
          <Box
            flexDirection="column"
            flexGrow={1}
            flexShrink={1}
            minWidth={0}
            paddingBottom={1}
          >
            <Box flexDirection="row" gap={1} justifyContent="space-between">
              <Box flexShrink={1} minWidth={0}>
                <Text wrap="truncate-end">
                  <Text color={color}>{stamp(version.at)}</Text>
                  {'  '}
                  {oneLine(ownWords(version.prompt)) || item.title}
                </Text>
              </Box>
              {version.restoredFrom === undefined && (
                <Box flexShrink={0}>
                  <Button key={`go:${key}`} onPress={() =>
                      isPromptShown && !isFolded
                        ? flip($, 'prompts', key)
                        : jump(key, version)
                    }
                  >
                    Go to that prompt
                  </Button>
                </Box>
              )}
            </Box>
            {!isFolded && isPromptShown && (
              <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1} gap={1}>
                <Text weight="semibold">{ownWords(version.prompt) || item.title}</Text>
                {reply === undefined ? (
                  <Text dimColor>The reply is no longer in this conversation.</Text>
                ) : (
                  <Markdown text={reply.slice(0, 20_000)} />
                )}
                <Text dimColor size="caption">
                  {`Shown here because the chat can't be scrolled: ${shown.reason}`}
                </Text>
              </Box>
            )}
            {!isFolded && (
              <Box flexDirection="column" overflowX="scroll">
                {rowsOf(version, isDiff ? before : undefined).map(row => (
                  <Text mono wrap="truncate-end">
                    <Text color={colorOf(row.by)}>{`v${row.by}`.padEnd(3)}▎ </Text>
                    <Text
                      strikethrough={row.isRemoved || row.isStruck === true}
                      dimColor={row.isRemoved || row.isStruck === true}
                      weight={version.n > 1 && row.by === version.n && !row.isRemoved ? 'semibold' : 'regular'}
                    >
                      {row.text}
                    </Text>
                  </Text>
                ))}
              </Box>
            )}
            {!isFolded && before !== undefined && (
              <Box flexDirection="row" gap={1} alignItems="center">
                <Text dimColor size="caption">
                  +{added} −{removed} lines
                </Text>
                <Button key={`diff:${key}`} plain dimColor onPress={() => flip($, 'changes', key)}>
                  {isDiff ? 'Hide removed' : 'Show removed'}
                </Button>
              </Box>
            )}
            {!isFolded && (
              <Box flexDirection="row" gap={1}>
                <Button
                  key={`copy:${key}`}
                  plain
                  dimColor
                  onPress={async press => {
                    const copied = await $.ui
                      .copy({ text: version.content, surface: press.surface })
                      .catch(() => ({ isCopied: false }))
                    $.ui.toast(
                      copied.isCopied
                        ? `Copied "${item.title}" v${version.n} as Markdown.`
                        : "Couldn't copy: the clipboard didn't confirm it.",
                    )
                  }}
                >
                  Copy as Markdown
                </Button>
                {!isLast && (
                  <Button key={`restore:${key}`} plain dimColor onPress={() => restore(item, version)}>
                    {`Restore v${version.n}`}
                  </Button>
                )}
              </Box>
            )}
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        {list.map(item => (
          <Box flexDirection="column">
            <Text weight="semibold">{item.title}</Text>
            {item.versions.map((version, at) => entry(item, version, at))}
          </Box>
        ))}
      </Box>
    )
  })
}
