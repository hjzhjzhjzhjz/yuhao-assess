import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { 大字集路徑, 解析大字集文本, 統計大字集收録 } from '../src/services/bigCharsetService.ts'
import { 格式化覆蓋率 } from '../src/utils/coveragePercent.ts'

const 大字集文本 = readFileSync(resolve(import.meta.dir, '../public/data/大字集.txt'), 'utf8')

describe('大字集數據源', () => {
  it('文件按每行一字收録 30,272 個不重複字符，按 Unicode 升序排列', () => {
    const 行 = 大字集文本.split(/\r?\n/).filter(Boolean)
    expect(行.length).toBe(30272)
    expect([...行].every(字 => [...字].length === 1)).toBe(true)
    expect(new Set(行).size).toBe(30272)
    const 碼點 = 行.map(字 => 字.codePointAt(0)!)
    for (let i = 1; i < 碼點.length; i++) expect(碼點[i]!).toBeGreaterThan(碼點[i - 1]!)
  })

  it('覆蓋基本區、擴A–G、兼容兩區與〇等代表字符', () => {
    const 集合 = 解析大字集文本(大字集文本)
    expect(集合.size).toBe(30272)
    for (const 字 of ['〇', '㐀', '中', '𣚎', '𫍙', '𫠜', '𬴃', '𰬸', '勇', '兀']) {
      expect(集合.has(字)).toBe(true)
    }
    expect(集合.has('A')).toBe(false)
    expect(集合.has('，')).toBe(false)
  })

  it('統計大字集收録即集合交集基數 |A ∩ S|', () => {
    const 集合 = 解析大字集文本(大字集文本)
    expect(統計大字集收録(['中', '文', '〇', '𰬸', 'A', '，'], 集合)).toBe(4)
    expect(統計大字集收録([], 集合)).toBe(0)
    expect(統計大字集收録(['中', '中', '㐀'], 集合)).toBe(3)
  })

  it('未滿覆蓋時不把 99.95% 四捨五入成 100.0%', () => {
    expect(格式化覆蓋率(30258, 30272)).toBe('99.95%')
    expect(格式化覆蓋率(999999, 1000000)).toBe('99.99%')
    expect(格式化覆蓋率(30272, 30272)).toBe('100.0%')
    expect(格式化覆蓋率(0, 30272)).toBe('0.0%')
    expect(格式化覆蓋率(5, 0)).toBe('0.0%')
  })

  it('公開路徑指向站點 data 目錄下的大字集.txt', () => {
    expect(大字集路徑()).toContain('大字集.txt')
    expect(大字集路徑()).toContain('/data/')
  })
})
