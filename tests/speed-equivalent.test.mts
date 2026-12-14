import { describe, expect, test } from 'bun:test'
import {
  從碼表計算加權速度當量,
  從編碼對頻率計算加權速度當量,
  計算等效空間利用率,
  計算編碼對頻率,
  計算速度指數,
} from '../src/services/speedEquivalentService'
import type { 碼表型别 } from '../src/types'

const 當量表: Record<string, number> = {
  ab: 1.2,
  bc: 1.4,
  cd: 1.6,
  de: 1.8,
  es: 1.3,
  st: 1.1,
  ',a': 1.5,
  'a,': 1.5,
  _a: 1.7,
  z_: 1.9,
}

/** 原口径：Map + 字符串切键对 → 查对象（改动前的实现，留作对照） */
function 原实现(
  碼表: 碼表型别,
  字頻: Record<string, number>,
  當量: Record<string, number>
): number {
  const 鍵對頻率 = 計算編碼對頻率(碼表, 字頻)
  return 從編碼對頻率計算加權速度當量(鍵對頻率, 當量)
}

describe('從碼表計算加權速度當量（扁平快速路徑）', () => {
  test('與原实现結果一致', () => {
    const 碼表: 碼表型别 = new Map([
      ['你', ['ab']],
      ['好', ['bc']],
      ['世', ['cd']],
      ['界', ['de']],
      ['啊', ['es']],
      ['哦', ['zz']], // 码对不在当量表
    ])
    const 字頻 = { 你: 100, 好: 50, 世: 25, 界: 10, 啊: 5, 哦: 999 }
    expect(從碼表計算加權速度當量(碼表, 字頻, 當量表)).toBeCloseTo(原实现(碼表, 字頻, 當量表), 12)
  })

  test('空碼表 / 全零字頻 / 碼對全不在當量表 → 0', () => {
    expect(從碼表計算加權速度當量(new Map(), { 你: 1 }, 當量表)).toBe(0)
    const 碼表: 碼表型别 = new Map([['你', ['ab']]])
    expect(從碼表計算加權速度當量(碼表, { 你: 0 }, 當量表)).toBe(0)
    expect(從碼表計算加權速度當量(new Map([['你', ['xy']]]), { 你: 1 }, 當量表)).toBe(0)
  })

  test('UTF-16 全形鍵位也按 code unit 精確匹配', () => {
    const 全形當量 = { ＡＢ: 1.7 }
    const 碼表: 碼表型别 = new Map([
      ['你', ['ＡＢ']],
      ['好', ['AB']],
    ])
    const 字頻 = { 你: 100, 好: 1000 }
    // 只有全形码命中；半形码不命中
    expect(從碼表計算加權速度當量(碼表, 字頻, 全形當量)).toBeCloseTo(1.7, 12)
  })

  test('選重鍵替換後仍能命中（默認 ; 選二重）', () => {
    const 碼表: 碼表型别 = new Map([['你', ['ab2']]])
    const 字頻 = { 你: 100 }
    const 當量2 = { ab: 1.2, 'b;': 1.4 }
    expect(從碼表計算加權速度當量(碼表, 字頻, 當量2)).toBeCloseTo(原实现(碼表, 字頻, 當量2), 12)
  })

  test('同一碼表換字頻不被快取污染', () => {
    const 碼表: 碼表型别 = new Map([
      ['你', ['ab']],
      ['好', ['bc']],
    ])
    expect(從碼表計算加權速度當量(碼表, { 你: 100 }, 當量表)).toBeCloseTo(1.2, 12)
    expect(從碼表計算加權速度當量(碼表, { 好: 100 }, 當量表)).toBeCloseTo(1.4, 12)
    // 再換回來
    expect(從碼表計算加權速度當量(碼表, { 你: 100 }, 當量表)).toBeCloseTo(1.2, 12)
  })

  test('同一碼表換選重鍵表不被快取污染', () => {
    const 碼表: 碼表型别 = new Map([['你', ['ab2']]])
    const 字頻 = { 你: 100 }
    const 當量3 = { ab: 1.2, 'b;': 1.4, b2: 1.8 }
    // 默認表 2→; → 命中 b;；自定義表 2→2 → 命中 b2
    expect(從碼表計算加權速度當量(碼表, 字頻, 當量3)).toBeCloseTo((1.2 + 1.4) / 2, 12)
    expect(從碼表計算加權速度當量(碼表, 字頻, 當量3, { '2': '2' })).toBeCloseTo((1.2 + 1.8) / 2, 12)
  })
})

describe('速度指數與等效空間利用率', () => {
  test('速度指數 = 100/當量，當量 1 得 100', () => {
    expect(計算速度指數(1)).toBe(100)
    expect(計算速度指數(1.25)).toBe(80)
    expect(計算速度指數(0)).toBe(0)
    expect(計算速度指數(-1)).toBe(0)
  })

  test('等效空間利用率 = 升累計平均當量達標的鍵對占比', () => {
    // 10 個鍵對當量 1.1…2.0；升序累計平均：1.1, 1.15, 1.2, 1.25, …
    const 表: Record<string, number> = {
      aa: 1.1,
      bb: 1.2,
      cc: 1.3,
      dd: 1.4,
      ee: 1.5,
      ff: 1.6,
      gg: 1.7,
      hh: 1.8,
      ii: 1.9,
      jj: 2.0,
    }
    expect(計算等效空間利用率(表, 1.2)).toBeCloseTo(0.3, 10) // 3/10，非 2/10
    expect(計算等效空間利用率(表, 1.5)).toBeCloseTo(0.9, 10) // 9/10（第 9 项累计平均恰为 1.5）
    expect(計算等效空間利用率(表, 2.0)).toBe(1)
    expect(計算等效空間利用率(表, 0)).toBe(0)
    expect(計算等效_space_空表()).toBe(0)
  })

  test('等效空間利用率忽略非字母鍵對，與官網 676 鍵對口徑一致', () => {
    const 表: Record<string, number> = { aa: 1, ab: 1.5 }
    // 數字、標點鍵對不計入；若計入會得到 2/3
    表['a1'] = 1
    表['_a'] = 1
    expect(計算等效空間利用率(表, 1)).toBeCloseTo(0.5, 10)
    expect(計算等效空間利用率({ a1: 1 }, 1)).toBe(0)
  })
})

function 計算等效_space_空表(): number {
  return 計算等效空間利用率({}, 1.2)
}
