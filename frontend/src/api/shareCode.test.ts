import { describe, expect, it } from 'vitest'

import {
  SHARE_CODE_ALPHABET,
  SHARE_CODE_LENGTH,
  isValidShareCode,
  normalizeShareCode,
  parseShareCode,
} from './shareCode'

describe('constants', () => {
  it('match the backend generator', () => {
    expect(SHARE_CODE_ALPHABET).toBe('23456789ABCDEFGHJKMNPQRSTUVWXYZ')
    expect(SHARE_CODE_ALPHABET).toHaveLength(31)
    expect(SHARE_CODE_LENGTH).toBe(10)
  })
})

describe('normalizeShareCode', () => {
  it('trims and upper-cases', () => {
    expect(normalizeShareCode('  abcdefghjk ')).toBe('ABCDEFGHJK')
    expect(normalizeShareCode('\tAbCd23\n')).toBe('ABCD23')
  })

  it('trims Unicode spaces the backend trims', () => {
    expect(normalizeShareCode(' abcdefghjk ')).toBe('ABCDEFGHJK')
  })

  it('does not validate', () => {
    expect(normalizeShareCode(' hello world ')).toBe('HELLO WORLD')
    expect(normalizeShareCode('')).toBe('')
  })
})

describe('isValidShareCode', () => {
  it('accepts a 10-character code from the alphabet, in any case and with surrounding spaces', () => {
    expect(isValidShareCode('ABCDEFGHJK')).toBe(true)
    expect(isValidShareCode('23456789AB')).toBe(true)
    expect(isValidShareCode('abcdefghjk')).toBe(true)
    expect(isValidShareCode('  ABCDEFGHJK\n')).toBe(true)
  })

  it('accepts every character of the alphabet', () => {
    for (let i = 0; i < SHARE_CODE_ALPHABET.length; i += 10) {
      const code = SHARE_CODE_ALPHABET.slice(i, i + 10).padEnd(10, '2')
      expect(isValidShareCode(code)).toBe(true)
    }
  })

  it.each([
    ['9 characters', 'ABCDEFGHJ'],
    ['11 characters', 'ABCDEFGHJKM'],
    ['empty', ''],
    ['only spaces', '          '],
  ])('rejects %s', (_case, code) => {
    expect(isValidShareCode(code)).toBe(false)
  })

  it.each(['0', '1', 'I', 'L', 'O', 'i', 'l', 'o'])('rejects the look-alike character %s', (char) => {
    expect(isValidShareCode(`ABCDEFGHJ${char}`)).toBe(false)
  })

  it.each([
    ['an inner space', 'ABCDE FGHJ'],
    ['a hyphen', 'ABCDE-FGHJ'],
    ['an accented letter', 'ABCDEFGHJÉ'],
    ['an emoji', 'ABCDEFGHJ😀'],
    ['a full-width letter', 'ABCDEFGHJＡ'],
  ])('rejects %s', (_case, code) => {
    expect(isValidShareCode(code)).toBe(false)
  })
})

describe('parseShareCode', () => {
  it('returns the normalized code when valid', () => {
    expect(parseShareCode(' abcdefghjk ')).toBe('ABCDEFGHJK')
  })

  it('returns null when invalid', () => {
    expect(parseShareCode('ABCDEFGHJ0')).toBeNull()
    expect(parseShareCode('short')).toBeNull()
  })
})
