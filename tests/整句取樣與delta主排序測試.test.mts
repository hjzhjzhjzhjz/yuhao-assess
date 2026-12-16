/**
 * 整句測評本轮優化的回歸：
 * - 提前上屏從「前 N 句」改爲全語料等距抽樣；
 * - 默認束没截斷過桶的失敗句，寬束必然同結果，不再重解；
 * - delta top5 重排可選套用到主排序（默認只統計對比）；
 * - 編輯距離公共前後綴剝除、逐字首選緩存不改變既有結果。
 */
import { describe, expect, test } from 'bun:test'
import type { 整句解碼器 } from '../src/services/sentenceEngine'
import { 寬束, 建立4gramDelta表, 評估句準率 } from '../src/services/sentenceEngine'
import type { 處理後的碼表結果介面 } from '../src/types'

const 假碼表 = {
  全碼表: new Map([
    ['甲', ['a']],
    ['乙', ['b']],
    ['丙', ['c']],
    ['丁', ['d']],
  ]),
} as unknown as 處理後的碼表結果介面

describe('提前上屏等距抽樣', () => {
  test('10 句抽 3 句覆蓋全語料（索引 1、5、8），不是只取前 3 句', async () => {
    const 字表 = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸']
    const 全碼表 = new Map(字表.map((字, i) => [字, [String.fromCharCode(97 + i)]]))
    const 反向 = new Map(字表.map((字, i) => [String.fromCharCode(97 + i), 字]))
    const 證據碼: string[] = []
    let 普通解碼次數 = 0
    const 解碼器 = {
      解碼: (碼: string) => {
        普通解碼次數 += 1
        return [{ 文本: 反向.get(碼) ?? '', 分數: 0 }]
      },
      解碼含證據: (碼: string) => {
        證據碼.push(碼)
        return {
          候選: [{ 文本: 反向.get(碼) ?? '', 分數: 0 }],
          證據: {
            prefixes: [],
            mergedIncompleteTail: false,
            neutralLowConfidence: false,
            confidenceTruncated: false,
          },
        }
      },
    } as unknown as 整句解碼器

    const 結果 = await 評估句準率(解碼器, { 全碼表 } as unknown as 處理後的碼表結果介面, 字表, {
      提前上屏上限: 3,
      搜索誤差復算: false,
    })
    expect(證據碼.sort()).toEqual(['b', 'f', 'i'])
    expect(普通解碼次數).toBe(7)
    expect(結果.提前上屏?.句數).toBe(3)
    expect(結果.句數).toBe(10)
  })

  test('上限 ≥ 總句數時全選（既有小語料測試口徑不變）', async () => {
    const 全碼表 = new Map([
      ['甲', ['a']],
      ['乙', ['b']],
    ])
    let 證據次數 = 0
    const 解碼器 = {
      解碼: () => [{ 文本: '甲', 分數: 0 }],
      解碼含證據: () => {
        證據次數 += 1
        return {
          候選: [{ 文本: '甲', 分數: 0 }],
          證據: { prefixes: [] },
        }
      },
    } as unknown as 整句解碼器
    const 結果 = await 評估句準率(
      解碼器,
      { 全碼表 } as unknown as 處理後的碼表結果介面,
      ['甲', '甲'],
      { 提前上屏上限: 2, 搜索誤差復算: false }
    )
    expect(證據次數).toBe(2)
    expect(結果.提前上屏?.句數).toBe(2)
  })
})

describe('搜索誤差：未截斷的失敗句跳過寬束重解', () => {
  test('主束没截斷 → 不呼叫寬束，仍計入復算句數與未救回', async () => {
    let 寬束次數 = 0
    const 解碼器 = {
      上次有截斷: false,
      解碼: (_碼: string, _上?: string, _重?: boolean, _證?: boolean, 束?: { 名稱: string }) => {
        if (束?.名稱 === 寬束.名稱) 寬束次數 += 1
        return [{ 文本: '甲丙', 分數: 1 }]
      },
      解碼含證據: () => ({ 候選: [{ 文本: '甲丙', 分數: 1 }], 證據: { prefixes: [] } }),
    } as unknown as 整句解碼器

    const 結果 = await 評估句準率(解碼器, 假碼表, ['甲乙'], { 提前上屏上限: 0 })
    expect(寬束次數).toBe(0)
    expect(結果.搜索誤差?.復算句數).toBe(1)
    expect(結果.搜索誤差?.救回句數).toBe(0)
    expect(結果.搜索誤差?.未救回句數).toBe(1)
  })

  test('主束截斷過 → 照舊寬束重解並可救回', async () => {
    let 寬束次數 = 0
    const 解碼器 = {
      上次有截斷: true,
      解碼: (_碼: string, _上?: string, _重?: boolean, _證?: boolean, 束?: { 名稱: string }) => {
        if (束?.名稱 === 寬束.名稱) {
          寬束次數 += 1
          return [{ 文本: '甲乙', 分數: 1 }]
        }
        return [{ 文本: '甲丙', 分數: 1 }]
      },
      解碼含證據: () => ({ 候選: [{ 文本: '甲丙', 分數: 1 }], 證據: { prefixes: [] } }),
    } as unknown as 整句解碼器

    const 結果 = await 評估句準率(解碼器, 假碼表, ['甲乙'], { 提前上屏上限: 0 })
    expect(寬束次數).toBe(1)
    expect(結果.搜索誤差?.救回句數).toBe(1)
    expect(結果.搜索誤差?.寬束句準率).toBe(100)
  })
})

describe('delta 重排可選套用到主排序', () => {
  const 假解碼器 = {
    上次有截斷: false,
    解碼: () => [],
    解碼含證據: () => ({
      候選: [
        { 文本: '甲乙丙戊', 分數: 11, 分段: '', 置信: 0, 最大名次: 1, 邊數: 1, 邊界: [] },
        { 文本: '甲乙丙丁', 分數: 10, 分段: '', 置信: 0, 最大名次: 1, 邊數: 1, 邊界: [] },
      ],
      證據: {
        prefixes: [],
        mergedIncompleteTail: false,
        neutralLowConfidence: false,
        confidenceTruncated: false,
      },
    }),
  } as unknown as 整句解碼器

  test('關閉時主指標仍按原排序（既有口徑）', async () => {
    const 結果 = await 評估句準率(假解碼器, 假碼表, ['甲乙丙丁'], {
      delta表: 建立4gramDelta表([['甲乙丙丁', 3]]),
    })
    expect(結果.首準率).toBe(0)
  })

  test('打開時主指標按重排後結果，逐句明細同步更新', async () => {
    const 結果 = await 評估句準率(假解碼器, 假碼表, ['甲乙丙丁'], {
      delta表: 建立4gramDelta表([['甲乙丙丁', 3]]),
      delta主排序: true,
      保留逐句: true,
    })
    expect(結果.首準率).toBe(100)
    expect(結果.字準率).toBe(100)
    expect(結果.錯例.length).toBe(0)
    expect(結果.delta重排?.重排前句準率).toBe(0)
    expect(結果.delta重排?.重排後句準率).toBe(100)
    const 明細 = 結果.逐句?.get('甲乙丙丁')
    expect(明細?.首選).toBe('甲乙丙丁')
    expect(明細?.名次).toBe(1)
  })
})
