/**
 * 搜索誤差寬束復算 + 提前上屏證據截斷保守折減
 *
 * - 默認束首選不對時用寬束重解一次，只作對比（主指標仍按默認束）；
 * - 證據份額的池子要含候選上限之外的全部完成項，並在截斷時按保留質量比例折減，
 *   避免把被剪掉的尾部質量忽略掉、把份額放大。
 */
import { describe, expect, test } from 'bun:test'
import {
  寬束,
  type 整句解碼器 as 整句解碼器型别,
  評估句準率,
  默認束寬,
} from '../src/services/sentenceEngine'
import { 整句解碼器 } from '../src/services/sentenceEngine/decoder'
import { 整句詞圖 } from '../src/services/sentenceEngine/lexicon'
import type { 處理後的碼表結果介面 } from '../src/types'

const 碼表 = {
  全碼表: new Map([
    ['甲', ['a']],
    ['乙', ['b']],
  ]),
} as unknown as 處理後的碼表結果介面

describe('搜索誤差寬束復算', () => {
  test('默認束失敗、寬束救回：單列救回率，主指標仍按默認束', async () => {
    let 寬束調用 = 0
    const 解碼器 = {
      解碼: (
        碼: string,
        _上下文?: string,
        _允許單字重碼?: boolean,
        _需要證據?: boolean,
        束寬參數?: { 名稱: string }
      ) => {
        if (碼 === 'ab' && 束寬參數?.名稱 === 寬束.名稱) {
          寬束調用 += 1
          return [{ 文本: '甲乙' }]
        }
        return [{ 文本: '甲丙' }]
      },
      解碼含證據: () => ({ 候選: [{ 文本: '甲丙' }], 證據: { prefixes: [] } }),
    } as unknown as 整句解碼器型别

    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙'])
    expect(結果.首準).toBe(0)
    expect(結果.首準率).toBe(0)
    expect(寬束調用).toBe(1)
    expect(結果.搜索誤差).toEqual({
      復算句數: 1,
      救回句數: 1,
      未救回句數: 0,
      救回率: 100,
      寬束句準率: 100,
      寬束名稱: 寬束.名稱,
    })
  })

  test('寬束仍未排第一算未救回；關閉復算時為 null', async () => {
    const 解碼器 = {
      解碼: () => [{ 文本: '甲丙' }],
      解碼含證據: () => ({ 候選: [{ 文本: '甲丙' }], 證據: { prefixes: [] } }),
    } as unknown as 整句解碼器型别

    const 結果 = await 評估句準率(解碼器, 碼表, ['甲乙'])
    expect(結果.搜索誤差?.復算句數).toBe(1)
    expect(結果.搜索誤差?.救回句數).toBe(0)
    expect(結果.搜索誤差?.未救回句數).toBe(1)
    expect(結果.搜索誤差?.救回率).toBe(0)
    expect(結果.搜索誤差?.寬束句準率).toBe(0)

    const 關閉 = await 評估句準率(解碼器, 碼表, ['甲乙'], { 搜索誤差復算: false })
    expect(關閉.搜索誤差).toBeNull()
  })

  test('默認束寬階梯比舊版寬，寬束再高一階', () => {
    expect(默認束寬.階梯[0]?.寬).toBe(200)
    expect(默認束寬.階梯[默認束寬.階梯.length - 1]?.寬).toBeGreaterThan(48)
    expect(默認束寬.末桶寬).toBeGreaterThan(48)
    expect(寬束.階梯[1]?.寬).toBeGreaterThan(默認束寬.階梯[1]?.寬 ?? 0)
    expect(寬束.末桶寬).toBeGreaterThan(默認束寬.末桶寬)
  })
})

describe('提前上屏證據對截斷保守折減', () => {
  const 字表 = [
    '甲',
    '乙',
    '丙',
    '丁',
    '戊',
    '己',
    '庚',
    '辛',
    '壬',
    '癸',
    '子',
    '丑',
    '寅',
    '卯',
    '辰',
    '巳',
    '午',
    '未',
    '申',
    '酉',
    '戌',
    '亥',
    '一',
    '二',
    '三',
  ]
  const 假模型 = { logp: () => 0 } as never
  const 建圖 = () => 整句詞圖.解析(字表.map(字 => `${字}\ta`).join('\n'))

  test('候選上限之外的完成項仍計入分母，份額不被 top20 放大', () => {
    const 解碼器 = new 整句解碼器(假模型, 建圖())
    const 解 = 解碼器.解碼含證據('a', '', true, true)
    expect(解.候選.length).toBe(20)
    // 25 個候選都在證據池：份額之和為 1，且 25 項都出現
    expect(解.證據.prefixes.length).toBe(字表.length)
    const 總 = 解.證據.prefixes.reduce((和, 項) => 和 + 項.份額, 0)
    expect(總).toBeCloseTo(1, 10)
    expect(解.證據.confidenceTruncated).toBe(false)
  })

  test('末桶截斷後按保留質量比例折減並標記 truncated', () => {
    const 解碼器 = new 整句解碼器(假模型, 建圖())
    const 全 = 解碼器.解碼含證據('a', '', true, true)
    const 小束 = { 名稱: '測試小束', 階梯: [{ 到: null as number | null, 寬: 5 }], 末桶寬: 5 }
    const 解 = 解碼器.解碼含證據('a', '', true, true, 小束)
    expect(解.候選.length).toBe(5)
    expect(解.證據.confidenceTruncated).toBe(true)
    // 保留候選的份額仍按全量計算（與全寬結果一致），不會被重新歸一化成 1/5
    for (const 項 of 解.證據.prefixes) {
      const 全項 = 全.證據.prefixes.find(對 => 對.文本 === 項.文本)
      expect(項.份額).toBeCloseTo(全項?.份額 ?? 0, 10)
    }
    const 保留合計 = 解.證據.prefixes.reduce((和, 項) => 和 + 項.份額, 0)
    expect(保留合計).toBeLessThan(1)
    expect(保留合計).toBeGreaterThan(0)
    expect(解.證據.prefixes.every(項 => !項.邊界閉合)).toBe(true)
  })
})
