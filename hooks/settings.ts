import { fmtTokens, isZone } from './format'

// `/gauge`: the plugin's settings by short names, read and changed without the /config menu.
// Each entry names its plugin.json `userConfig` field and turns a typed word into that field's value.

type Value = boolean | string | number
type Setting = {
  name: string
  field: string
  about: string
  // The words it takes, for the list and for an error.
  takes: string
  parse: (word: string) => Value | null
  show: (v: unknown) => string
}

const BOOL: Record<string, boolean> = { on: true, off: false, true: true, false: false, yes: true, no: false, show: true, hide: false }
const toggle = (name: string, field: string, about: string): Setting => ({
  name,
  field,
  about,
  takes: 'on | off',
  parse: w => BOOL[w.toLowerCase()] ?? null,
  show: v => (v === true ? 'on' : 'off'),
})
const percent = (name: string, field: string, about: string): Setting => ({
  name,
  field,
  about,
  takes: '0-100',
  parse: w => (/^\d+(\.\d+)?%?$/.test(w) && parseFloat(w) <= 100 ? parseFloat(w) : null),
  show: v => `${v}%`,
})
// A choice field takes one of its plugin.json options, or a short word for it. Pairs, not an object:
// an object would list number-like words (`12`, `24`) first.
const choice = (name: string, field: string, about: string, words: [string, string][]): Setting => ({
  name,
  field,
  about,
  takes: words.map(([w]) => w).join(' | '),
  parse: w => words.find(([k, o]) => k === w.toLowerCase() || o.toLowerCase() === w.toLowerCase())?.[1] ?? null,
  show: v => words.find(([, o]) => o === v)?.[0] ?? String(v),
})

export const SETTINGS: Setting[] = [
  toggle('model', 'showModel', 'Show the model name'),
  toggle('effort', 'showEffort', 'Show the effort level'),
  toggle('week', 'showWeek', 'Show the weekly limit (7d)'),
  choice('reset', 'resetShows', 'How the 5h reset is written', [['both', 'in 0:52 at 3:40pm'], ['time', 'at 3:40pm'], ['countdown', 'in 0:52']]),
  toggle('reset-always', 'alwaysShowReset', 'Always show the 5h reset (off: only from the highlight level)'),
  choice('clock', 'clockStyle', 'Clock format', [['auto', 'auto'], ['12', '12-hour (3:40pm)'], ['24', '24-hour (15:40)']]),
  {
    name: 'zone',
    field: 'timeZone',
    about: "Time zone for the reset time (auto: your computer's)",
    takes: 'auto | a zone such as Asia/Kolkata',
    parse: w => (/^(auto|clear|none|off)$/i.test(w) ? '' : isZone(w) ? w : null),
    show: v => (typeof v === 'string' && v ? v : 'auto'),
  },
  percent('highlight', 'noticeAt', 'Usage turns bold from here'),
  percent('warn', 'alertAt', 'Usage turns orange from here'),
]

export const COMMAND = {
  name: 'gauge',
  description: 'Show or change context-gauge settings',
  argumentHint: '[setting] [value]',
} as const

export type Parsed = { field: string; value: Value; name: string } | { error: string } | { list: true }

// `""` lists; `zone Asia/Kolkata` or `zone=Asia/Kolkata` sets. A value may have spaces (`reset in 0:52`).
export function parse(args: string): Parsed {
  const text = args.trim()
  if (!text || /^(list|show|help)$/i.test(text)) return { list: true }
  const [, name = '', rest = ''] = /^([\w-]+)\s*(?:=\s*|\s+)?([\s\S]*)$/.exec(text) ?? []
  const s = SETTINGS.find(x => x.name === name.toLowerCase() || x.field.toLowerCase() === name.toLowerCase())
  if (!s) return { error: `No setting "${name}". Settings: ${SETTINGS.map(x => x.name).join(', ')}.` }
  const word = rest.trim().replace(/^["']|["']$/g, '')
  if (!word) return { error: `${s.name} takes ${s.takes}. Example: /gauge ${s.name} ${s.takes.split(' | ')[0]}` }
  const value = s.parse(word)
  return value === null ? { error: `${s.name} takes ${s.takes}, not "${word}".` } : { field: s.field, value, name: s.name }
}

// The list `/gauge` prints: every setting with its value, then the window ctx is measured against.
export function list(options: Readonly<Record<string, unknown>>, ctx: { window: number | null; capped: boolean }): string {
  const width = Math.max(...SETTINGS.map(s => s.name.length))
  const rows = SETTINGS.map(s => `  ${s.name.padEnd(width)}  ${s.show(options[s.field]).padEnd(8)}  ${s.about} (${s.takes})`)
  const limit =
    ctx.window === null
      ? 'ctx limit: not known yet (after the first response)'
      : `ctx limit: ${fmtTokens(ctx.window)}, ${ctx.capped ? 'your auto-compact window' : "the model's context window"} (detected)`
  return ['context-gauge settings. Change one with /gauge <setting> <value>.', ...rows, limit].join('\n')
}

export const shown = (name: string, value: Value) => SETTINGS.find(s => s.name === name)!.show(value)
