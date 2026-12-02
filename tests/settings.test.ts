import { describe, expect, test } from 'claude-code/testing'

import { list, parse, SETTINGS } from '../hooks/settings'

describe('/gauge', () => {
  test('nothing, list or help lists', () => {
    for (const args of ['', '  ', 'list', 'help']) expect(parse(args)).toEqual({ list: true })
  })

  test('toggles take on/off and their like', () => {
    expect(parse('model off')).toEqual({ field: 'showModel', value: false, name: 'model' })
    expect(parse('effort on')).toEqual({ field: 'showEffort', value: true, name: 'effort' })
    expect(parse('week=hide')).toEqual({ field: 'showWeek', value: false, name: 'week' })
    expect(parse('reset-always no')).toEqual({ field: 'alwaysShowReset', value: false, name: 'reset-always' })
  })

  test('choices take a short word or the option itself', () => {
    expect(parse('reset time')).toEqual({ field: 'resetShows', value: 'at 3:40pm', name: 'reset' })
    expect(parse('reset in 0:52')).toEqual({ field: 'resetShows', value: 'in 0:52', name: 'reset' })
    expect(parse('clock 24')).toEqual({ field: 'clockStyle', value: '24-hour (15:40)', name: 'clock' })
  })

  test('zone takes a known zone, or auto for the computer\'s', () => {
    expect(parse('zone Asia/Kolkata')).toEqual({ field: 'timeZone', value: 'Asia/Kolkata', name: 'zone' })
    expect(parse('zone auto')).toEqual({ field: 'timeZone', value: '', name: 'zone' })
    expect('error' in parse('zone Mars/Base')).toBe(true)
  })

  test('percentages from 0 to 100', () => {
    expect(parse('highlight 60')).toEqual({ field: 'noticeAt', value: 60, name: 'highlight' })
    expect(parse('warn 90%')).toEqual({ field: 'alertAt', value: 90, name: 'warn' })
    expect('error' in parse('warn 140')).toBe(true)
  })

  test('an unknown setting or a missing value says what to type', () => {
    const p = parse('colour red')
    expect('error' in p && p.error).toContain('Settings: model, effort')
    const q = parse('clock')
    expect('error' in q && q.error).toContain('/gauge clock auto')
  })

  test('the list shows each setting and the detected ctx limit', () => {
    const text = list({ showModel: true, showEffort: false, resetShows: 'at 3:40pm', clockStyle: 'auto', timeZone: '', noticeAt: 75 }, { window: 400_000, capped: true })
    for (const s of SETTINGS) expect(text).toContain(s.name)
    expect(text).toContain('time ')
    expect(text).toContain('75%')
    expect(text).toContain('ctx limit: 400k, your auto-compact window (detected)')
    expect(list({}, { window: null, capped: false })).toContain('not known yet')
  })
})
