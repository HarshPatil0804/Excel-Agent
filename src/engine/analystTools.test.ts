import { describe, expect, it } from 'vitest'
import { previewFindReplace } from './analystTools'
import { applyProductDerivation, derivationValue } from './exactDerivation'
import type { DataRow } from '../types'

describe('find and replace', () => {
  it('previews literal matches without mutating the input', () => {
    const rows: DataRow[] = [
      { code: 'AB-12', amount: 10, flag: true, note: 'AB one' },
      { code: 'ab-13', amount: 20, flag: false, note: 'other' },
      { code: null, amount: 30, flag: true, note: 'AB two' },
    ]
    const preview = previewFindReplace(rows, { column: 'code', find: 'AB', replace: 'ZX', caseSensitive: false })
    expect(preview.cellsChanged).toBe(2)
    expect(preview.rowsAffected).toBe(2)
    expect(preview.rows[0]!.code).toBe('ZX-12')
    expect(preview.rows[1]!.code).toBe('ZX-13')
    expect(preview.rows[0]!.amount).toBe(10)
    expect(preview.rows[0]!.note).toBe('AB one')
    expect(rows[0]!.code).toBe('AB-12')
    expect(preview.samples[0]).toMatchObject({ rowNumber: 1, column: 'code', before: 'AB-12', after: 'ZX-12' })
  })

  it('treats replacement text literally and leaves numeric or boolean cells alone', () => {
    const rows: DataRow[] = [{ text: 'cost is 5 dollars', number: 5, flag: false }]
    const preview = previewFindReplace(rows, { column: 'text', find: '5 dollars', replace: '$5 (approx.)', caseSensitive: true })
    expect(preview.rows[0]!.text).toBe('cost is $5 (approx.)')
    expect(preview.rows[0]!.number).toBe(5)
    expect(preview.rows[0]!.flag).toBe(false)
    const noMatch = previewFindReplace(rows, { column: 'text', find: '', replace: 'x', caseSensitive: true })
    expect(noMatch.cellsChanged).toBe(0)
  })
})

describe('deterministic formula recovery', () => {
  const rows: DataRow[] = [
    { a: 10, b: 4, target: null },
    { a: 9, b: 3, target: 3 },
    { a: 8, b: 0, target: null },
    { a: 7, b: 2, target: null },
  ]

  it('supports add, subtract, multiply, divide and percent without overwriting observed values', () => {
    expect(applyProductDerivation(rows, 'target', 'a', 'b', 'add').rows[0]!.target).toBe(14)
    expect(applyProductDerivation(rows, 'target', 'a', 'b', 'subtract').rows[0]!.target).toBe(6)
    expect(applyProductDerivation(rows, 'target', 'a', 'b', 'multiply').rows[0]!.target).toBe(40)
    expect(applyProductDerivation(rows, 'target', 'a', 'b', 'divide').rows[0]!.target).toBe(2.5)
    expect(applyProductDerivation(rows, 'target', 'a', 'b', 'percent').rows[0]!.target).toBe(250)
    const derived = applyProductDerivation(rows, 'target', 'a', 'b', 'divide')
    expect(derived.rows[1]!.target).toBe(3)
    expect(derived.rows[2]!.target).toBeNull()
    expect(derived.cellsChanged).toBe(2)
  })

  it('rejects division by zero and non-finite values', () => {
    expect(derivationValue('divide', 5, 0)).toBeNull()
    expect(derivationValue('percent', 5, 0)).toBeNull()
    expect(derivationValue('multiply', Number.MAX_VALUE, 10)).not.toBeNull()
    expect(Number.isFinite(derivationValue('multiply', 1e308, 1e308) ?? 0)).toBe(false)
  })
})
