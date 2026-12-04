import { describe, expect, it } from 'vitest'

import {
  DISPLAY_NAME_MAX_LENGTH,
  GAME_NAME_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  codePointLength,
  trimInput,
  validateDisplayName,
  validateGameName,
  validateTitle,
} from './validation'

const EMOJI = '😀' // U+1F600: 1 code point, 2 UTF-16 units
const FAMILY = '👨‍👩‍👧' // man ZWJ woman ZWJ girl: 5 code points

describe('limits', () => {
  it('match the backend', () => {
    expect(TITLE_MAX_LENGTH).toBe(100)
    expect(DISPLAY_NAME_MAX_LENGTH).toBe(40)
    expect(GAME_NAME_MAX_LENGTH).toBe(100)
  })
})

describe('trimInput', () => {
  it('removes leading and trailing ASCII whitespace and keeps inner spaces', () => {
    expect(trimInput(' \t\n\r\v\f Friday  night \n')).toBe('Friday  night')
  })

  it('removes the no-break spaces and other Unicode spaces the backend trims', () => {
    // NBSP, figure space, narrow NBSP, em space, ideographic space, line and paragraph separators
    expect(trimInput('    　Catan  ')).toBe('Catan')
  })

  it('removes the information separators U+001C to U+001F, as Java does', () => {
    expect(trimInput('\x1C\x1DCatan\x1E\x1F')).toBe('Catan')
  })

  it('keeps U+FEFF, which the backend does not trim (unlike String.prototype.trim)', () => {
    expect(trimInput('﻿Catan')).toBe('﻿Catan')
  })
})

describe('codePointLength', () => {
  it('counts code points, not UTF-16 units', () => {
    expect(EMOJI.length).toBe(2)
    expect(codePointLength(EMOJI)).toBe(1)
    expect(codePointLength(`Hi ${EMOJI}`)).toBe(4)
  })

  it('counts every code point of a joined emoji sequence and of combining marks', () => {
    expect(codePointLength(FAMILY)).toBe(5)
    expect(codePointLength('é')).toBe(2) // e + combining acute
  })

  it('is 0 for the empty string', () => {
    expect(codePointLength('')).toBe(0)
  })
})

describe.each([
  ['validateTitle', validateTitle, 100],
  ['validateDisplayName', validateDisplayName, 40],
  ['validateGameName', validateGameName, 100],
] as const)('%s', (_name, validate, max) => {
  it('returns the trimmed value', () => {
    expect(validate('  Catan \n')).toEqual({ ok: true, value: 'Catan' })
  })

  it.each([
    ['empty', ''],
    ['spaces only', '   '],
    ['no-break spaces only', '  '],
  ])('rejects %s as required', (_case, input) => {
    expect(validate(input)).toEqual({ ok: false, error: 'required' })
  })

  it('accepts exactly the limit and rejects one more (ASCII)', () => {
    expect(validate('a'.repeat(max))).toEqual({ ok: true, value: 'a'.repeat(max) })
    expect(validate('a'.repeat(max + 1))).toEqual({ ok: false, error: 'tooLong', maxLength: max })
  })

  it('accepts exactly the limit and rejects one more (emoji, 2 UTF-16 units each)', () => {
    expect(validate(EMOJI.repeat(max))).toEqual({ ok: true, value: EMOJI.repeat(max) })
    expect(validate(EMOJI.repeat(max + 1))).toEqual({ ok: false, error: 'tooLong', maxLength: max })
  })

  it('counts the length after trimming', () => {
    expect(validate(`   ${'a'.repeat(max)}   `)).toEqual({ ok: true, value: 'a'.repeat(max) })
  })

  it('counts a joined emoji sequence by its code points', () => {
    // max - 4 letters + a 5-code-point family = max + 1
    expect(validate('a'.repeat(max - 4) + FAMILY)).toEqual({ ok: false, error: 'tooLong', maxLength: max })
    expect(validate('a'.repeat(max - 5) + FAMILY)).toEqual({ ok: true, value: 'a'.repeat(max - 5) + FAMILY })
  })
})
