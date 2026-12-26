/**
 * 對齊 Hime / nova-eval 的三項口徑回歸測試：
 * - #1 缺字句計入嚴格句準率分母，並給出缺字原因樣本
 * - #2 導出始終清除空白（含全角空格），歸一化默認關閉、可選打開
 * - #3 導出前自檢 id 是否 1..N 完備且無重複，避免外部打分器報錯或靜默失分
 */
import { describe, expect, test } from 'bun:test'
import type { 整句解碼器 } from '../src/services/sentenceEngine'
import { 評估句準率 } from '../src/services/sentenceEngine'
import type { 處理後的碼表結果介面 } from '../src/types'
import { 清理nova輸出, 生成首選結果文件 } from '../src/services/sentenceExportService'

const 碼表 = {
  全碼表: new Map([
    ['甲', ['a']],
    ['乙', [';']],
    ['丙', ['f']],
    ['丁', ['j']],
  ]),
} as unknown as 處理後的碼表結果介面

const 解碼器 = {
  解碼: (碼: string) => {
    const 表: Record<string, string> = { 'a;': '甲乙', 'a;fj': '甲乙丙丁' }
    const 文本 = 表[碼]
    return 文本 ? [{ 文本, 分數: 0 }] : []
  },
  解碼含證據: () => ({ 候選: [], 證據: { prefixes: [] } }),
} as unknown as 整句解碼器

describe('#1 缺字句計入嚴格句準率分母', () => {
  test('可編碼句全對時嚴格句準率仍因缺字句下降，並記錄缺字原因', async () => {
    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙', '甲乙丙丁', '甲乙戊'], {
      提前上屏上限: 0,
    })
    expect(結果.句數).toBe(2)
    expect(結果.缺字句).toBe(1)
    expect(結果.總句數).toBe(3)
    expect(結果.首準率).toBe(100)
    expect(結果.嚴格句準率).toBeCloseTo((2 / 3) * 100, 6)
    expect(結果.嚴格置信區間[0]).toBeLessThan(結果.置信區間[0])
    expect(結果.缺字原因).toHaveLength(1)
    expect(結果.缺字原因[0]).toContain('戊')
  })

  test('嚴格置信區間用總句數而非解碼句數', async () => {
    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙', '甲乙戊'], { 提前上屏上限: 0 })
    expect(結果.嚴格句準率).toBeCloseTo(50, 6)
    expect(結果.嚴格置信區間[1]).toBeLessThan(100)
  })
})

describe('#2 nova-eval 輸出清理與可選歸一化', () => {
  test('空白（含全角空格、(tab)）始終清除，嚴格口徑不改字', () => {
    expect(清理nova輸出('她 地 得\t其它\u3000甲', false)).toBe('她地得其它甲')
  })

  test('歸一化對齊 score.py::norm：其它→其他、她它→他、地得→的', () => {
    expect(清理nova輸出('她 地 得\t其它\u3000', true)).toBe('他的的其他')
  })

  test('導出默認清理空白但不歸一化，打開開關後才歸一化', () => {
    const 逐句 = new Map([['甲乙', { 碼: 'a;', 首選: '她 地\t其它\u3000', 名次: 1, 字錯: 0 }]])
    const 嚴格 = 生成首選結果文件(['甲乙'], 逐句)
    expect(嚴格.文本).toBe('1\t她地其它\n')
    const 歸一 = 生成首選結果文件(['甲乙'], 逐句, null, { 歸一化: true })
    expect(歸一.文本).toBe('1\t他的其他\n')
  })
})

describe('#3 導出 id 完備性與重複自檢', () => {
  const 逐句 = new Map([['甲乙', { 碼: 'a;', 首選: '甲乙', 名次: 1, 字錯: 0 }]])

  test('1..N 連續無重複 → 校驗通過', () => {
    const 匯出 = 生成首選結果文件(['甲乙', '甲乙丙丁'], 逐句, ['1', '2'])
    expect(匯出.校驗).toEqual({
      完備: true,
      重複編號: [],
      缺失編號: [],
      重複總數: 0,
      缺失總數: 0,
    })
  })

  test('重複 id 被攔下（nova_eval.score::load_output 會直接報錯）', () => {
    const 匯出 = 生成首選結果文件(['甲乙', '甲乙丙丁'], 逐句, ['1', '1'])
    expect(匯出.校驗.完備).toBe(false)
    expect(匯出.校驗.重複總數).toBe(1)
    expect(匯出.校驗.重複編號).toEqual(['1'])
  })

  test('缺失 id 被攔下（外部打分器會按空輸出靜默失分）', () => {
    const 匯出 = 生成首選結果文件(['甲乙', '甲乙丙丁'], 逐句, ['1', '3'])
    expect(匯出.校驗.完備).toBe(false)
    expect(匯出.校驗.缺失總數).toBe(1)
    expect(匯出.校驗.缺失編號).toEqual(['2'])
  })

  test('非數字 id 退回 1..N 序號後自身完備，但仍標記編號非數字', () => {
    const 匯出 = 生成首選結果文件(['甲乙', '甲乙丙丁'], 逐句, ['s-1', 's-2'])
    expect(匯出.編號非數字).toBe(true)
    expect(匯出.校驗.完備).toBe(true)
    expect(匯出.文本).toBe('1\t甲乙\n2\t\n')
  })
})
