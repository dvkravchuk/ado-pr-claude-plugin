export type Tone = 'success' | 'warning' | 'error' | 'merged' | 'subtle' | 'suggestion'

/** One PR's line on the band: its parts drawn one after another, a part without a tone dim. `isBusy`: a build is queued or running. `needsWork`: a failed build, a conflict or a comment without an answer. */
export type PrLine = { id: number; repo: string; url: string; parts: { text: string; tone: Tone | null }[]; pending: number; isBusy: boolean; needsWork: boolean }

/** The watched backlog item and the person's task under it, for the band's row above the PRs; `tone`: the task's state category, else the item's. */
export type WorkLine = {
  pbi: { id: number; url: string; state: string }
  task: { id: number; label: string; url: string; state: string } | null
  tone: Tone
}

export type Live = {
  isOn: boolean
  isChecking: boolean
  checkedAt: number | null
  error: string | null
  autoFix: boolean
  ending: 'merged' | 'abandoned' | null
  lastWake: { at: number; what: string } | null
  prs: PrLine[]
  work: WorkLine | null
  lastMove: { at: number; what: string } | null
  /** /pr-watch keeps the row in view though nothing needs anyone. */
  isPinned: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'ado-pr-watch': { live: Live; isExpanded: boolean }
  }
}
