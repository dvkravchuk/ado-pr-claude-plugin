export type Tone = 'success' | 'warning' | 'error' | 'merged' | 'subtle' | 'suggestion'

/** One PR's line on the band: its parts drawn one after another, a part without a tone dim. `isBusy`: a build is queued or running. */
export type PrLine = { id: number; repo: string; url: string; parts: { text: string; tone: Tone | null }[]; pending: number; isBusy: boolean }

export type Live = {
  isOn: boolean
  isChecking: boolean
  checkedAt: number | null
  error: string | null
  autoFix: boolean
  ending: 'merged' | 'abandoned' | null
  lastWake: { at: number; what: string } | null
  prs: PrLine[]
}

declare module 'claude-code' {
  interface PluginState {
    'ado-pr-watch': { live: Live; isExpanded: boolean }
  }
}
