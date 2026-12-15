/**
 * 整句測評口徑修復回歸測試：
 * - 1–3 字短句不再歸進 4–9 字桶
 * - 逐字首選字準率分母只計有首選串的句子
 * - 分詞與字數按碼點切分（擴展區漢字不被代理對拆成兩個）
 */
import { describe, expect, test } from 'bun:test'
import type { 整句解碼器, 整句詞圖 } from '../src/services/sentenceEngine'
import { 評估句準率 } from '../src/services/sentenceEngine'
import { 計算整句測評 } from '../src/services/sentenceEvaluationService'
import type { 處理後的碼表結果介面 } from '../src/types'

const 全碼表 = new Map([
  ['甲', ['a']],
  ['乙', [';']],
  ['丙', ['f']],
  ['丁', ['j']],
])
const 碼表 = { 全碼表 } as unknown as 處理後的碼表結果介面

const 解碼器 = {
  解碼: (碼: string) => {
    const 表: Record<string, string> = { 'a;': '甲乙', 'a;fj': '甲乙丙丁' }
    const 文本 = 表[碼]
    return 文本 ? [{ 文本, 分數: 0 }] : []
  },
  解碼含證據: () => ({ 候選: [], 證據: { prefixes: [] } }),
} as unknown as 整句解碼器

describe('整句測評口徑修復', () => {
  test('1–3 字短句有獨立句長桶', async () => {
    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙', '甲乙丙丁'], {
      提前上屏上限: 0,
    })
    expect(結果.句長分桶.map(項 => 項.名稱)).toEqual(['1–3 字', '4–9 字'])
    expect(結果.句長分桶[0]?.句數).toBe(1)
    expect(結果.句長分桶[1]?.句數).toBe(1)
  })

  test('逐字首選字準率分母只計有首選串的句子字數', async () => {
    const 詞圖 = {
      取邊: (碼: string) => {
        if (碼 === 'a') return [{ 文本: '甲', 名次: 1 }]
        if (碼 === ';') return [{ 文本: '戊', 名次: 1 }]
        return undefined
      },
    } as unknown as 整句詞圖
    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙', '甲乙丙丁'], {
      提前上屏上限: 0,
      詞圖,
    })
    // 第 1 句有首選串「甲戊」（錯 1 字 / 2 字），第 2 句缺首選串不進分母
    expect(結果.逐字首選?.句數).toBe(1)
    expect(結果.逐字首選?.字準率).toBe(50)
  })

  test('分詞與字數按碼點切分，擴展區漢字不算兩個字', () => {
    const 擴展字 = '𠀀'
    const 字列 = [...擴展字]
    const 擴展碼表 = {
      全碼加選重鍵表: new Map([
        ['甲', ['a']],
        [擴展字, ['b']],
        ['乙', ['c']],
      ]),
      簡碼加選重鍵表: new Map([
        ['甲', ['a']],
        [擴展字, ['b']],
        ['乙', ['c']],
      ]),
      詞語簡碼加選重鍵表: new Map([['丙丁', ['x']]]),
      詞語全碼加選重鍵表: new Map([['丙丁', ['x']]]),
    } as unknown as 處理後的碼表結果介面
    expect(字列.length).toBe(1)
    const 結果 = 計算整句測評(擴展碼表, [`甲${擴展字}乙`])
    expect(結果.全碼.總字數).toBe(3)
    expect(結果.簡碼.總字數).toBe(3)
  })
})
