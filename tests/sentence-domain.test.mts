/**
 * 分領域統計的單元測試
 *
 * 分領域的價值在「整體平均把短板抹平」：3 句全對 + 1 句全錯，整體 75%，
 * 宏平均只有 50%。領域數不足兩個時不出表（那和整體數字一模一樣）。
 */
import { describe, expect, test } from 'bun:test'
import {
  取領域中文名,
  領域中文名表,
  領域許可表,
} from '../src/services/novaEvalCorpus'
import type { 整句解碼器 } from '../src/services/sentenceEngine'
import { 評估句準率 } from '../src/services/sentenceEngine'
import type { 處理後的碼表結果介面 } from '../src/types'

/* 每字一個鍵，够拼出下面幾句就行 */
const 全碼表 = new Map([
  ['甲', ['a']],
  ['乙', ['b']],
  ['丙', ['c']],
  ['丁', ['d']],
])
const 碼表 = { 全碼表 } as unknown as 處理後的碼表結果介面

/** 鍵流 → 候選文本：前三句解對，第四句故意解錯一個字 */
const 候選表: Record<string, string[]> = {
  abcd: ['甲乙丙丁'],
  bcda: ['乙丙丁甲'],
  cdab: ['丙丁甲乙'],
  dabc: ['丁甲乙丁'],
}

const 解碼器 = {
  解碼: (碼: string) => (候選表[碼] ?? []).map(文本 => ({ 文本 })),
  解碼含證據: (碼: string) => ({
    候選: (候選表[碼] ?? []).map(文本 => ({ 文本 })),
    證據: { prefixes: [] },
  }),
} as unknown as 整句解碼器

const 句子 = ['甲乙丙丁', '乙丙丁甲', '丙丁甲乙', '丁甲乙丙']
/* 前三句屬 A 領域（全對），最後一句屬 B 領域（解錯） */
const 領域 = ['A', 'A', 'A', 'B']

const 評估 = (額外: Record<string, unknown> = {}) =>
  評估句準率(解碼器, 碼表, 句子, { 提前上屏上限: 0, ...額外 })

describe('分領域統計', () => {
  test('按領域分組，句準率由低到高', async () => {
    const 結果 = await 評估({ 領域 })
    expect(結果.句數).toBe(4)
    expect(結果.首準率).toBe(75)
    expect(結果.分領域.map(項 => 項.名稱)).toEqual(['B', 'A'])
    const [乙, 甲] = 結果.分領域
    expect(乙?.句數).toBe(1)
    expect(乙?.首準).toBe(0)
    expect(乙?.句準率).toBe(0)
    expect(乙?.字準率).toBe(75)
    expect(乙?.置信區間[0]).toBe(0)
    expect(甲?.句數).toBe(3)
    expect(甲?.句準率).toBe(100)
    expect(甲?.字準率).toBe(100)
  })

  test('宏平均是各領域的算術平均，與整體加權值不同', async () => {
    const 結果 = await 評估({ 領域 })
    expect(結果.宏平均?.句準率).toBe(50)
    expect(結果.宏平均?.字準率).toBe(87.5)
    expect(結果.首準率).toBe(75)
  })

  test('各領域句數之和等於總句數', async () => {
    const 結果 = await 評估({ 領域 })
    const 合計 = 結果.分領域.reduce((和, 項) => 和 + 項.句數, 0)
    expect(合計).toBe(結果.句數)
  })

  test('没傳領域時不出表，宏平均爲 null', async () => {
    const 結果 = await 評估()
    expect(結果.分領域).toEqual([])
    expect(結果.宏平均).toBeNull()
  })

  test('只有一個領域時不出表（與整體數字重複）', async () => {
    const 結果 = await 評估({ 領域: ['A', 'A', 'A', 'A'] })
    expect(結果.分領域).toEqual([])
    expect(結果.宏平均).toBeNull()
  })

  test('空標籤歸到「未標註」', async () => {
    const 結果 = await 評估({ 領域: ['', '', 'A', 'A'] })
    expect(結果.分領域.map(項 => 項.名稱).sort()).toEqual(['A', '未標註'])
  })

  test('領域數組比句子短時不越界，缺的按未標註算', async () => {
    const 結果 = await 評估({ 領域: ['A'] })
    expect(結果.分領域.map(項 => 項.名稱).sort()).toEqual(['A', '未標註'])
    const 合計 = 結果.分領域.reduce((和, 項) => 和 + 項.句數, 0)
    expect(合計).toBe(4)
  })

  test('缺字句不進任何領域的分母', async () => {
    /* 戊不在碼表裏：整句跳過，兩個領域都不該多出這一句 */
    const 結果 = await 評估句準率(解碼器, 碼表, [...句子, '戊'], {
      提前上屏上限: 0,
      領域: [...領域, 'B'],
    })
    expect(結果.缺字句).toBe(1)
    expect(結果.句數).toBe(4)
    const 合計 = 結果.分領域.reduce((和, 項) => 和 + 項.句數, 0)
    expect(合計).toBe(4)
  })
})

describe('領域中文名', () => {
  test('nova-eval 的 23 個領域都有中文名', () => {
    const 領域 = Object.keys(領域許可表)
    expect(領域).toHaveLength(23)
    expect(Object.keys(領域中文名表)).toHaveLength(23)
    for (const 名 of 領域) {
      const 中文 = 取領域中文名(名)
      expect(中文).not.toBe(名)
      expect(中文).toMatch(/\p{Script=Han}/u)
    }
  })

  test('上傳 TSV 自帶的未知領域原樣返回', () => {
    expect(取領域中文名('custom-domain')).toBe('custom-domain')
    expect(取領域中文名('')).toBe('')
  })
})
