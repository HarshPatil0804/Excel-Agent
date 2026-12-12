import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { profileDataset } from '../profiler/profile'
import { executeRiskyDecision } from './riskyDecisions'
import { serializeCsv, serializeJson, serializeXlsx, type ExportColumn } from '../lib/exportData'
import { parseCsvText } from '../parsers/csv'
import type { DataRow, RiskyDecision } from '../types'

const decision = (kind: RiskyDecision['kind'], columns: string[], options: RiskyDecision['options'] = {}): RiskyDecision => ({ kind, columns, options })

describe('Phase 4 data integrity', () => {
  it('keeps leading zeros, unsafe long integers, numeric zero and boolean false', () => {
    const rows: DataRow[] = [
      { order_code: '0001', long_code: '9007199254740993', amount: 0, active: false },
      { order_code: '0002', long_code: '9007199254740994', amount: 10, active: true },
    ]
    const profile = profileDataset(rows)
    expect(profile.columns.find((column) => column.name === 'order_code')?.inferredType).toBe('text')
    expect(profile.columns.find((column) => column.name === 'long_code')?.inferredType).toBe('text')
    expect(profile.columns.find((column) => column.name === 'amount')?.nullCount).toBe(0)
    expect(profile.columns.find((column) => column.name === 'active')?.nullCount).toBe(0)
    expect(serializeCsv(rows, [{ source: 'order_code', name: 'order_code' }, { source: 'amount', name: 'amount' }, { source: 'active', name: 'active' }]).replaceAll('\r\n', '\n')).toContain('order_code,amount,active\n0001,0,false')
  })

  it('leaves source rows and observed values unchanged on dry runs', () => {
    const rows: DataRow[] = [{ v: 1 }, { v: null }, { v: 'N/A' }]
    const snapshot = structuredClone(rows)
    const preview = executeRiskyDecision(rows, decision('fill-missing', ['v'], { strategy: 'median' }), [], true)
    expect(preview.result.cellsChanged).toBe(2)
    expect(rows).toEqual(snapshot)
    expect(rows[1]?.v).toBeNull()
  })

  it('round trips leading-zero text and null-versus-empty through CSV, JSON and XLSX', () => {
    const rows: DataRow[] = [{ code: '0001', missing: null, empty: '', zero: 0, active: false }]
    const columns: ExportColumn[] = ['code', 'missing', 'empty', 'zero', 'active'].map((name) => ({ source: name, name }))
    const csv = parseCsvText(serializeCsv(rows, columns)).rows[0]!
    expect(csv.code).toBe('0001')
    expect(csv.zero).toBe('0')
    expect(csv.active).toBe('false')
    const json = JSON.parse(serializeJson(rows, columns)) as DataRow[]
    expect(json[0]?.missing).toBeNull()
    expect(json[0]?.empty).toBe('')
    const workbook = XLSX.read(serializeXlsx(rows, columns), { type: 'array' })
    const sheet = workbook.Sheets[workbook.SheetNames[0]!]!
    const cells = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null })
    expect(String(cells[0]?.code)).toBe('0001')
    expect(cells[0]?.zero).toBe(0)
    expect(cells[0]?.active).toBe(false)
  })
})
