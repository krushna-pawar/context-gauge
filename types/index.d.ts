export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

export type Snap = {
  model: string | null
  effort: string | null
  mode: string | null
  ctxTokens: number | null
  ctxWindow: number | null
  ctxPercent: number | null
  /** A compaction window below the model's (`window`), which /context measures against: read for the model window `of`. */
  ctxCap?: { window: number; of: number } | null
  limits: Limit[]
}

declare module 'claude-code' {
  interface PluginState {
    'context-gauge': { snap: Snap }
  }
}
