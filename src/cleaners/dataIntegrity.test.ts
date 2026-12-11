import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { profileDataset } from '../profiler/profile'
import { LOW_RISK_RULES, buildSmartCleanPlan, runSmartClean } from '../engine/smartClean'
import { serializeCsv, serializeJson, serializeXlsx, spreadsheetSafeValue, verifyExport, type ExportColumn } from '../lib/exportData'
import { parseCsvText } from '../parsers/csv'
import { lexicalNumberRisk } from './rules'
import type { DataRow } from '../types'

const ID_VALUES = ['0001', '001234', '000000', '0123', '0', '0.00', '-001', '001.50', '1E05', '12345678901234567890']

describe('lexical number preservation', () => {
  it('keeps ambiguous numeric spellings as text through profiling and Smart Clean', () => {
    const rows: DataRow[] = ID_VALUES.map((value, index) => ({ code: value, amount: String(index + 1), flag: index === 0 }))
    const before = structuredClone(rows)
    const profile = profileDataset(rows, Object.keys(rows[0]!))
    const code = profile.columns.find((column) => column.name === 'code')!
    expect(code.inferredType).toBe('text')
    expect(code.issues).toContainEqual(expect.objectContaining({ code: 'identifier-column' }))
    const cleaned = runSmartClean(rows, profile)
    expect(cleaned.rows.map((row) => row.code)).toEqual(ID_VALUES)
    expect(cleaned.groups.find((group) => group.ruleId === 'formatted-numbers')?.columns).not.toContain('code')
    expect(rows).toEqual(before)
  })

  it('converts identifier-like text only when the analyst opts in', () => {
    const rows: DataRow[] = [{ code: '0001' }, { code: '0002' }]
    const profile = profileDataset(rows, ['code'])
    const rules = LOW_RISK_RULES.map((rule) => rule.kind === 'formatted-numbers' ? { ...rule, options: { allowIdentifierConversion: true } } : rule)
    const plan = buildSmartCleanPlan(profile, [], rules, rows)
    expect(plan.find((item) => item.rule.kind === 'formatted-numbers')?.columns).toContain('code')
    const cleaned = runSmartClean(rows, profile, [], undefined, rules)
    expect(cleaned.rows.map((row) => row.code)).toEqual([1, 2])
  })

  it('classifies each risky spelling without treating zero or plain numbers as risky', () => {
    expect(lexicalNumberRisk('0001')).toBe('leading-zero')
    expect(lexicalNumberRisk('001.50')).toBe('leading-zero')
    expect(lexicalNumberRisk('-001')).toBe('leading-zero')
    expect(lexicalNumberRisk('12345678901234567890')).toBe('unsafe-integer')
    expect(lexicalNumberRisk('0')).toBeNull()
    expect(lexicalNumberRisk('0.00')).toBeNull()
    expect(lexicalNumberRisk('1E05')).toBeNull()
    expect(lexicalNumberRisk('-12.5')).toBeNull()
  })

  it('exports preserved identifiers and large integers without precision loss', () => {
    const rows: DataRow[] = ID_VALUES.map((value) => ({ code: value }))
    const columns: ExportColumn[] = [{ source: 'code', name: 'code', type: 'text' }]
    const csv = parseCsvText(serializeCsv(rows, columns)).rows.map((row) => row.code)
    // Text that starts with '-' is formula-triggering, so the safe export prefixes it.
    expect(csv).toEqual(ID_VALUES.map((value) => value.startsWith('-') ? `'${value}` : value))
    expect((JSON.parse(serializeJson(rows, columns)) as DataRow[]).map((row) => row.code)).toEqual(ID_VALUES)
    const book = XLSX.read(serializeXlsx(rows, columns), { type: 'array' })
    const sheet = book.Sheets[book.SheetNames[0]!]!
    expect(sheet.A2).toMatchObject({ t: 's', v: '0001' })
    expect(sheet.A8).toMatchObject({ t: 's', v: "'-001" })
    expect(sheet.A11).toMatchObject({ t: 's', v: '12345678901234567890' })
    expect(verifyExport(serializeCsv(rows, columns), 'csv', rows, columns).pass).toBe(true)
  })

  it('keeps zero, false, and missing values distinct through Smart Clean', () => {
    const rows: DataRow[] = [{ n: '0', flag: 'false', note: '' }, { n: '1', flag: 'true', note: 'kept' }]
    const cleaned = runSmartClean(rows, profileDataset(rows, Object.keys(rows[0]!)))
    expect(cleaned.rows[0]?.n === 0 || cleaned.rows[0]?.n === '0').toBe(true)
    expect(cleaned.rows[0]?.flag === false || cleaned.rows[0]?.flag === 'false').toBe(true)
    expect(cleaned.rows[0]?.note).toBeNull()
    expect(cleaned.rows[1]?.note).toBe('kept')
  })
})

describe('spreadsheet formula safety', () => {
  const rows: DataRow[] = [
    { risk: '=1+1', plus: '+SUM(A1:A2)', minus: '-2+3', at: '@cmd', spaced: ' \t=cmd', negative: -12.5, numericText: '-42', multiline: '=1+\n2', comma: '=1,2' },
  ]

  it('prefixes formula-like text in CSV while keeping numeric values intact', () => {
    const columns: ExportColumn[] = [
      { source: 'risk', name: 'risk', type: 'text' }, { source: 'plus', name: 'plus', type: 'text' },
      { source: 'minus', name: 'minus', type: 'text' }, { source: 'at', name: 'at', type: 'text' },
      { source: 'spaced', name: 'spaced', type: 'text' }, { source: 'negative', name: 'negative', type: 'float' },
      { source: 'numericText', name: 'numericText', type: 'float' }, { source: 'multiline', name: 'multiline', type: 'text' },
      { source: 'comma', name: 'comma', type: 'text' },
    ]
    const csv = serializeCsv(rows, columns)
    const parsed = parseCsvText(csv).rows[0]!
    expect(parsed.risk).toBe("'=1+1")
    expect(parsed.plus).toBe("'+SUM(A1:A2)")
    expect(parsed.minus).toBe("'-2+3")
    expect(parsed.at).toBe("'@cmd")
    expect(parsed.spaced).toBe("' \t=cmd")
    expect(parsed.negative).toBe('-12.5')
    expect(parsed.numericText).toBe('-42')
    expect(parsed.multiline).toBe("'=1+\n2")
    expect(parsed.comma).toBe("'=1,2")
    expect(verifyExport(csv, 'csv', rows, columns).pass).toBe(true)
    expect(rows[0]?.risk).toBe('=1+1')
  })

  it('writes formula-like text as text cells in XLSX and passes verification', () => {
    const columns: ExportColumn[] = [
      { source: 'risk', name: 'risk', type: 'text' }, { source: 'plus', name: 'plus', type: 'text' },
      { source: 'minus', name: 'minus', type: 'text' }, { source: 'at', name: 'at', type: 'text' },
      { source: 'spaced', name: 'spaced', type: 'text' }, { source: 'negative', name: 'negative', type: 'float' },
      { source: 'numericText', name: 'numericText', type: 'float' }, { source: 'multiline', name: 'multiline', type: 'text' },
      { source: 'comma', name: 'comma', type: 'text' },
    ]
    const bytes = serializeXlsx(rows, columns)
    const book = XLSX.read(bytes, { type: 'array', raw: true })
    const sheet = book.Sheets[book.SheetNames[0]!]!
    expect(sheet.A2).toMatchObject({ t: 's', v: "'=1+1" })
    expect(sheet.F2).toMatchObject({ t: 'n', v: -12.5 })
    expect(sheet.G2).toMatchObject({ t: 'n', v: -42 })
    expect(verifyExport(bytes, 'xlsx', rows, columns)).toMatchObject({ pass: true, mismatches: [] })
  })

  it('leaves safe text and typed numbers unchanged', () => {
    expect(spreadsheetSafeValue('plain', 'text')).toBe('plain')
    expect(spreadsheetSafeValue(-3.5, 'float')).toBe(-3.5)
    expect(spreadsheetSafeValue('café, line', 'text')).toBe('café, line')
  })
})
