import { describe, expect, test } from 'bun:test'
import { 對比逐句, 麥尼馬檢驗 } from '../src/services/sentenceCompareService'
import type { 逐句明細 } from '../src/services/sentenceEngine'

const 明細 = (首選: string, 名次: number, 字錯 = 名次 === 1 ? 0 : 1): 逐句明細 => ({
  碼: 'abcd',
  首選,
  名次,
  字錯,
})

describe('麥尼馬檢驗', () => {
  test('没有分歧句时 p 值記 1', () => {
    expect(麥尼馬檢驗(0, 0)).toEqual({ 統計量: 0, p值: 1 })
  })

  test('分歧完全對稱（b = c）時不顯著', () => {
    // 連續性修正下 b = c 的統計量是 1/(b+c)，p 值不到 1 但遠高於 0.05
    const { 統計量, p值 } = 麥尼馬檢驗(10, 10)
    expect(統計量).toBeCloseTo(0.05, 5)
    expect(p值).toBeGreaterThan(0.8)
  })

  test('一邊壓倒性勝出時 p 值很小', () => {
    const { p值 } = 麥尼馬檢驗(30, 2)
    expect(p值).toBeLessThan(0.001)
  })

  test('統計量按連續性修正算', () => {
    // (|30-2|-1)^2 / 32 = 729/32 = 22.78
    const { 統計量 } = 麥尼馬檢驗(30, 2)
    expect(統計量).toBeCloseTo(22.78, 2)
  })

  test('小樣本（b+c 很小）不輕易顯著', () => {
    const { p值 } = 麥尼馬檢驗(4, 0)
    expect(p值).toBeGreaterThan(0.05)
  })
})

describe('對比逐句', () => {
  test('只比共同句，缺一邊的句子不進分母', () => {
    const 甲 = new Map([
      ['今天天氣很好', 明細('今天天氣很好', 1)],
      ['我們去公園散步', 明細('我們去公園散布', 2)],
      ['只有甲有的句子', 明細('只有甲有的句子', 1)],
    ])
    const 乙 = new Map([
      ['今天天氣很好', 明細('今天天氣很好', 1)],
      ['我們去公園散步', 明細('我們去公園散步', 1)],
    ])
    const 結果 = 對比逐句(甲, 乙)
    expect(結果.共同句數).toBe(2)
    expect(結果.兩者皆對).toBe(1)
    expect(結果.兩者皆錯).toBe(0)
    expect(結果.僅甲判對總數).toBe(0)
    expect(結果.僅乙判對總數).toBe(1)
    expect(結果.僅乙判對[0]?.句子).toBe('我們去公園散步')
    expect(結果.僅乙判對[0]?.甲首選).toBe('我們去公園散布')
    expect(結果.僅乙判對[0]?.乙名次).toBe(1)
    expect(結果.甲句準率).toBe(50)
    expect(結果.乙句準率).toBe(100)
  })

  test('兩者皆錯計入共同句但不進差異列表', () => {
    const 甲 = new Map([['今天天氣很好', 明細('今天天氣很好嗎', 3)]])
    const 乙 = new Map([['今天天氣很好', 明細('今天天氣很棒', 2)]])
    const 結果 = 對比逐句(甲, 乙)
    expect(結果.共同句數).toBe(1)
    expect(結果.兩者皆錯).toBe(1)
    expect(結果.僅甲判對).toEqual([])
    expect(結果.僅乙判對).toEqual([])
    expect(結果.配對.p值).toBe(1)
  })

  test('候選外（名次記 6）算錯', () => {
    const 甲 = new Map([['今天天氣很好', 明細('今天天氣很好', 1)]])
    const 乙 = new Map([['今天天氣很好', 明細('完全不同的句子', 6)]])
    const 結果 = 對比逐句(甲, 乙)
    expect(結果.僅甲判對總數).toBe(1)
    expect(結果.僅甲判對[0]?.乙名次).toBe(6)
  })

  test('字準率按共同句的總編輯距離算', () => {
    const 甲 = new Map([
      ['今天天氣很好', 明細('今天天氣很好', 1, 0)],
      ['我們去公園散步', 明細('我們去公園散布', 2, 1)],
    ])
    const 乙 = new Map([
      ['今天天氣很好', 明細('今天天氣很好', 1, 0)],
      ['我們去公園散步', 明細('我們去公園散步', 1, 0)],
    ])
    const 結果 = 對比逐句(甲, 乙)
    // 共同 13 字（6 + 7），甲錯 1 字 → 1 - 1/13
    expect(結果.甲字準率).toBeCloseTo((1 - 1 / 13) * 100, 5)
    expect(結果.乙字準率).toBe(100)
  })

  test('差異列表受上限截斷，總數另報', () => {
    const 甲 = new Map<string, 逐句明細>()
    const 乙 = new Map<string, 逐句明細>()
    for (let i = 0; i < 10; i++) {
      const 句 = `第${i}句今天天氣很好`
      甲.set(句, 明細(句, 1))
      乙.set(句, 明細(`錯${i}`, 2))
    }
    const 結果 = 對比逐句(甲, 乙, 3)
    expect(結果.僅甲判對.length).toBe(3)
    expect(結果.僅甲判對總數).toBe(10)
  })

  test('空輸入不炸', () => {
    const 結果 = 對比逐句(new Map(), new Map())
    expect(結果.共同句數).toBe(0)
    expect(結果.甲句準率).toBe(0)
    expect(結果.配對.p值).toBe(1)
  })
})
