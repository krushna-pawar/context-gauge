import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionUsage, Timer } from 'claude-code'

import type { Snap } from '../types'
import { footer, FOOTER_DEFAULTS, isZone, rail, type FooterOptions, type Row, type Seg, type Tone } from './format'
import { COMMAND, list, parse, shown as said } from './settings'

const COLORS: Record<Tone, string> = { text: 'text', muted: 'inactive', accent: 'claude', critical: 'error', track: 'subtle' }

// The footer shares its row with Claude Code's own hint, whose length the engine does not report.
// These are that hint's cells at its shortest in each permission mode (`  ⏸ manual mode on · ? for
// shortcuts`); where it is longer, the engine shortens it.
const HINT_CELLS: Record<string, number> = { default: 37, acceptEdits: 41, plan: 37, auto: 38, bypassPermissions: 47 }
// A gap of 2 after the hint, and the 2 cells the engine keeps empty at the row's right edge.
const FOOTER_MARGINS = 4

const EMPTY: Snap = { model: null, effort: null, mode: null, ctxTokens: null, ctxWindow: null, ctxPercent: null, ctxCap: null, limits: [] }
const snap = atom({ plugin: 'context-gauge', key: 'snap' } as const, EMPTY)

const patch = ($: EngineInterface, change: Partial<Snap>) => update($, snap, s => ({ ...EMPTY, ...s, ...change }))

// A response that reports no 5h/7d windows (a session before its first request) keeps the last readings.
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
// A compaction window below the model's (say 400k on a 1M model, set by CLAUDE_CODE_AUTO_COMPACT_WINDOW
// or autoCompactWindow) is the real limit: ctx measures against it, as /context does.
// It applies only to the model window it was read for: after a switch of model it waits for the next read.
type Cap = Snap['ctxCap']
const fromUsage = (u: Pick<SessionUsage, 'context' | 'rateLimits'>, cap: Cap): Partial<Snap> => {
  const limits = u.rateLimits.filter(r => num(r.percentUsed) !== null).map(r => ({ kind: r.kind, percentUsed: r.percentUsed, resetsAt: r.resetsAt }))
  const tokens = num(u.context.tokens)
  const window = num(u.context.window)
  const limit = cap && cap.of === window ? cap.window : null
  return {
    ctxTokens: tokens,
    ctxWindow: limit ?? window,
    ctxPercent: limit === null ? num(u.context.percent) : tokens === null ? null : Math.min(100, Math.round((tokens / limit) * 100)),
    ...(limits.length ? { limits } : {}),
  }
}

// The window /context measures against, when below the model's. Its `summary` breakdown estimates
// locally and sends no request.
const capOf = ($: EngineInterface): Promise<{ cap: Cap; usage: SessionUsage | null }> =>
  $.session
    .usage({ breakdown: 'summary' })
    .then(usage => {
      const window = num(usage.context.breakdown?.rawMaxTokens)
      const of = num(usage.context.window)
      return { cap: window !== null && of !== null && window > 0 && window < of ? { window, of } : null, usage }
    })
    .catch(() => ({ cap: null, usage: null }))

// Re-reads the cap (the model or the settings may have moved it) and measures the last reading against it.
const recap = async ($: EngineInterface) => {
  const { cap, usage } = await capOf($)
  if (usage) await update($, snap, s => ({ ...EMPTY, ...s, ctxCap: cap, ...fromUsage(usage, cap) }))
}

const model = ($: EngineInterface) => $.session.model().catch(() => null)
const settings = ($: EngineInterface) => $.settings.read().catch(() => null)

const EFFORTS = ['low', 'medium', 'high', 'xhigh']
const MODES = ['default', 'acceptEdits', 'bypassPermissions', 'plan', 'dontAsk', 'auto', 'delegate']

const effortIn = (s: Record<string, unknown> | null): string | null =>
  typeof s?.effortLevel === 'string' && EFFORTS.includes(s.effortLevel) ? s.effortLevel : null

function modeIn(s: Record<string, unknown> | null): string | null {
  const m = (s?.permissions as { defaultMode?: unknown } | undefined)?.defaultMode
  if (m === 'manual') return 'default'
  return typeof m === 'string' && MODES.includes(m) ? m : null
}

const noteMode = async ($: EngineInterface, e: { agent_id?: string; permission_mode?: string }) => {
  if (e.agent_id === undefined && e.permission_mode) await patch($, { mode: e.permission_mode })
}

let tick: Timer | undefined

export const register: Register = (on, options) => {
  const percent = (v: unknown, fallback: number) => (typeof v === 'number' ? Math.min(100, Math.max(0, v)) : fallback)
  const alertAt = percent(options?.alertAt, FOOTER_DEFAULTS.alertAt)
  const shown: FooterOptions = {
    model: options?.showModel !== false,
    effort: options?.showEffort === true,
    week: options?.showWeek !== false,
    reset: options?.resetShows === 'at 3:40pm' ? 'time' : options?.resetShows === 'in 0:52' ? 'countdown' : 'both',
    resetAlways: options?.alwaysShowReset !== false,
    noticeAt: Math.min(percent(options?.noticeAt, FOOTER_DEFAULTS.noticeAt), alertAt),
    alertAt,
    hour12: String(options?.clockStyle).startsWith('12') || (!String(options?.clockStyle).startsWith('24') && FOOTER_DEFAULTS.hour12),
    timeZone: typeof options?.timeZone === 'string' && isZone(options.timeZone.trim()) ? options.timeZone.trim() : '',
    utc: FOOTER_DEFAULTS.utc,
  }

  on('session.start', async ($, e, next) => {
    tick ??= $.clock.every(60_000, () => $.ui.invalidate('ui.render'))
    await $.command.register(COMMAND).catch(() => null)
    const [name, usage, set] = await Promise.all([model($), $.session.usage().catch(() => null), settings($)])
    await update($, snap, s => {
      const was = { ...EMPTY, ...s }
      return { ...was, model: name, ...(usage ? fromUsage(usage, was.ctxCap) : {}), effort: was.effort ?? effortIn(set), mode: was.mode ?? modeIn(set) }
    })
    await recap($)
    return next(e)
  })

  on('session.end', { reason: 'clear' }, async ($, e, next) => {
    await patch($, { ctxTokens: null, ctxPercent: null })
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    await Promise.all([model($).then(m => patch($, { model: m })), recap($)])
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) await patch($, { effort: e.effort === undefined ? null : String(e.effort) })
    return yield* next(e)
  })

  // `next(e)` may resolve once the picker opens, before a choice: only a setting that moved is news.
  on('command.run', { command: 'effort' }, async ($, e, next) => {
    const before = effortIn(await settings($))
    const out = await next(e)
    const after = effortIn(await settings($))
    if (after !== null && after !== before) await patch($, { effort: after })
    return out
  }).catch(($, e, next) => next(e))

  // `/gauge` lists the settings; `/gauge <setting> <value>` changes one. A change reloads the plugin
  // with the new options, so it shows at once.
  on('command.run', { command: COMMAND.name }, async ($, e) => {
    const p = parse(e.args)
    if ('list' in p) {
      const s = { ...EMPTY, ...(await read($, snap)) }
      return { text: list(options ?? {}, { window: s.ctxWindow, capped: !!s.ctxCap && s.ctxCap.window === s.ctxWindow }) }
    }
    if ('error' in p) return { text: p.error }
    const rows = await $.config.list().catch(() => [])
    const key = rows.find(r => r.key.startsWith('context-gauge') && r.key.endsWith(`.${p.field}`))?.key ?? `context-gauge.${p.field}`
    const r = await $.config.set({ key, value: p.value }).catch((err: unknown) => ({ deny: err instanceof Error ? err.message : String(err) }))
    return { text: r.deny ? `Couldn't change ${p.name}: ${r.deny}` : `${p.name} is now ${said(p.name, p.value)}.` }
  })

  on('session.measure', async ($, e, next) => {
    await update($, snap, s => ({ ...EMPTY, ...s, ...fromUsage(e, s?.ctxCap) }))
    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => (await noteMode($, e), next(e))).catch(($, e, next) => next(e))
  on('classic.UserPromptSubmit', async ($, e, next) => (await noteMode($, e), next(e))).catch(($, e, next) => next(e))
  on('classic.PostToolUse', async ($, e, next) => (await noteMode($, e), next(e))).catch(($, e, next) => next(e))
  on('classic.Stop', async ($, e, next) => (await noteMode($, e), next(e))).catch(($, e, next) => next(e))

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const s = { ...EMPTY, ...(await read($, snap)) }
    const modes = e.props.modes.join(' & ')
    const room = (e.viewport?.columns ?? 80) - ((s.mode && HINT_CELLS[s.mode]) || 41) - FOOTER_MARGINS - (modes ? modes.length + 2 : 0)
    const groups = footer(s, room, await $.clock.now(), shown)
    if (!groups.length) return next(e)
    if (modes) groups.push([{ text: modes, tone: 'muted' }])
    return (
      <Box flexDirection="row" columnGap={2}>
        {groups.map((group, i) => {
          const press = group[0]!.press
          const spans = group.map((p, j) => (
            <Text key={String(j)} color={COLORS[p.tone]} bold={p.bold}>
              {p.text}
            </Text>
          ))
          return press ? (
            <Button key={press} plain onPress={() => void $.command.run({ command: press, args: '' }).catch(() => $.ui.toast(`Couldn't open the picker. Type /${press} instead.`))}>
              {spans}
            </Button>
          ) : (
            <Text key={String(i)}>{spans}</Text>
          )
        })}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || e.surface === 'terminal') return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const r = rail({ ...EMPTY, ...(await read($, snap)) }, e.props.bodyColumns, await $.clock.now())
    const span = (part: Seg, key?: string) => (
      <Text key={key} color={COLORS[part.tone]} bold={part.bold}>
        {part.text}
      </Text>
    )
    // One Text around the spans: as flex items of their own, the spaces at their ends (" / ") are dropped.
    const spans = (row: Row) => <Text>{row.map((p, j) => span(p, String(j)))}</Text>
    const sep = <Text color={COLORS.muted}>│</Text>
    const gauges = r.gauges.map((g, i) => (
      <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="row" alignItems="center" columnGap={r.gap}>
        {i > 0 ? sep : null}
        <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="row" alignItems="center" justifyContent="center" columnGap={r.gap}>
          <Box flexShrink={0}>{span(g.label)}</Box>
          {r.bars ? (
            // A thin strip, not ━ glyphs (the font is proportional), never under 4 cells: shorter reads as a dot.
            <Box flexGrow={1} width={0} minWidth={4} height={1} alignItems="center">
              <Box flexGrow={1} height={0.25} backgroundColor={COLORS.track} flexDirection="row" overflow="hidden">
                {g.fill > 0 ? <Box width={`${g.fill}%`} height="100%" backgroundColor={COLORS.accent} /> : null}
              </Box>
            </Box>
          ) : null}
          <Box flexShrink={0}>{span(g.pct)}</Box>
          {g.tail.length ? <Box flexShrink={0}>{spans(g.tail)}</Box> : null}
        </Box>
      </Box>
    ))
    const box = { borderStyle: 'round', borderColor: 'claude', paddingX: r.paddingX, marginTop: 1 } as const
    const left = <Box flexShrink={0}>{span(r.left)}</Box>
    const right = <Box flexShrink={0}>{spans(r.right)}</Box>
    if (r.stacked) {
      return (
        <Box {...box} flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between" columnGap={r.gap}>
            {left}
            {right}
          </Box>
          <Box flexDirection="row" alignItems="center" columnGap={r.gap}>
            {gauges}
          </Box>
        </Box>
      )
    }
    return (
      <Box {...box} flexDirection="row" alignItems="center" columnGap={r.gap}>
        {left}
        {sep}
        <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="row" alignItems="center" columnGap={r.gap}>
          {gauges}
        </Box>
        {sep}
        {right}
      </Box>
    )
  })
}
