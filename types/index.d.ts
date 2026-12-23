export type Version = {
  /** 1 for the first save; never reused within an item. */
  n: number
  at: number
  /** The prompt that made this version, and its transcript row when known. */
  prompt: string
  promptId?: string
  content: string
  /** For each line of `content`, the version that last changed it. */
  blame: number[]
  restoredFrom?: number
}

export type Item = { id: string; title: string; versions: Version[] }

export type LastPrompt = { text: string; id?: string }

/**
 * Which `item@version` entries show changes or the prompt. The latest version
 * is open unless in `folded`; an earlier one is folded unless in `opened`.
 */
export type View = {
  folded: string[]
  changes: string[]
  prompts: string[]
  opened: string[]
  /** Why the chat last refused to scroll to a prompt. */
  reason: string
}

declare module 'claude-code' {
  interface PluginState {
    'side-show': {
      items: Shaped<Item[]>
      view: Shaped<View>
      prompt: Shaped<LastPrompt>
    }
  }
}
