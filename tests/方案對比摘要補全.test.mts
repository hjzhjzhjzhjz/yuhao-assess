/**
 * 方案對比摘要補全（字根手感、整句測評）回歸測試
 *
 * 覆蓋：
 * - 導入校驗接納 字根手感 / 整句測評 兩類摘要，空的字根手感被跳過但不連累整份方案
 * - 合併測評結果：新的覆蓋舊的，字根手感按字頻來源合併（不抹掉舊來源）
 * - 建立整句測評摘要：只留頭部指標，去掉逐句 / 分領域 / 明細，且符合導入 Schema
 */
import { describe, expect, it } from 'bun:test'
import { 解析導入JSON } from '../src/schemas/importScheme.ts'
import { 合併測評結果 } from '../src/services/exportService.ts'
import { 當前算法版本 } from '../src/services/sentenceAlgorithmVersion.ts'
import type { 句準結果 } from '../src/services/sentenceEngine'
import { 建立整句測評摘要, 計算整句測評 } from '../src/services/sentenceEvaluationService.ts'
import type { 處理後的碼表結果介面 } from '../src/types'

const 碼表 = {
  全碼加選重鍵表: new Map([
    ['甲', ['a']],
    ['乙', ['b2']],
  ]),
  簡碼加選重鍵表: new Map([
    ['甲', ['a']],
    ['乙', ['b2']],
  ]),
} as unknown as 處理後的碼表結果介面

const 手感分項 = {
  參照字符數: 10,
  參照總頻率: 100,
  命中字符數: 8,
  差手感加權頻率: 0.12,
  差手感占比: 0.12,
  類别統計: {
    大跨: { 加權頻率: 0.05, 出現字符數: 2 },
    小跨: { 加權頻率: 0.04, 出現字符數: 3 },
    干擾: { 加權頻率: 0.02, 出現字符數: 1 },
    錯手: { 加權頻率: 0.01, 出現字符數: 1 },
  },
}

const 字根手感 = {
  各字頻: {
    知乎簡體字頻: { 全碼: 手感分項, 簡碼: 手感分項 },
  },
  更新時間: '2026-01-01T00:00:00.000Z',
}

const 語料 = { 來源: 'nova-eval', 句數: 2, 字數: 3, 領域數: 1, 哈希: 'abc' }

function 造句準(): 句準結果 {
  return {
    句數: 2,
    首準: 1,
    首準率: 50,
    置信區間: [10, 90],
    字準率: 80,
    錯字數: 1,
    字總數: 5,
    錯誤分解: { 替換: 1, 删除: 0, 插入: 0 },
    平均名次: 1,
    候選内平均名次: 1,
    名次分布: [{ k: 1, 句數: 1, 比例: 50 }],
    候選外: { 句數: 0, 比例: 0 },
    句長分桶: [],
    分領域: [
      {
        名稱: '文學',
        句數: 2,
        首準: 1,
        句準率: 50,
        置信區間: [10, 90],
        字準率: 80,
        錯字: 1,
        字數: 5,
      },
    ],
    宏平均: null,
    逐字首選: { 句數: 2, 句準率: 50, 字準率: 80, 多餘字段: 1 },
    提前上屏: {
      覆蓋率: 10,
      上屏準確率: 99,
      正確前綴覆蓋率: 11,
      多餘字段: 1,
    },
    搜索誤差: {
      復算句數: 3,
      救回句數: 1,
      未救回句數: 2,
      救回率: 33.33,
      寬束句準率: 60,
      寬束名稱: '寬束',
    },
  } as unknown as 句準結果
}

const 合法方案骨架 = {
  元數據: {
    方案名: '測試方案',
    標識符: 'test',
    版本: '1.0.0',
    創建時間: '2024-01-01T00:00:00.000Z',
    更新時間: '2024-01-01T00:00:00.000Z',
  },
  方案參數: { 最大碼長: 4 },
}

describe('方案對比摘要補全', () => {
  it('建立整句測評摘要：只留頭部指標，去掉逐句與明細', () => {
    const 結果 = 計算整句測評(碼表, ['甲乙', '甲乙'])
    const 摘要 = 建立整句測評摘要({ 結果, 句準: 造句準(), 語料 })

    expect(摘要.語料).toEqual(語料)
    expect(摘要.句準.句數).toBe(2)
    expect(摘要.句準.首準率).toBe(50)
    expect(摘要.句準.字準率).toBe(80)
    expect(摘要.句準.置信區間).toEqual([10, 90])
    // 明細塊被裁掉
    expect(Object.keys(摘要.句準.逐字首選 ?? {}).sort()).toEqual(['句數', '句準率', '字準率'])
    expect(Object.keys(摘要.句準.提前上屏 ?? {}).sort()).toEqual([
      '上屏準確率',
      '正確前綴覆蓋率',
      '覆蓋率',
    ])
    expect(Object.keys(摘要.句準.搜索誤差 ?? {}).sort()).toEqual([
      '寬束句準率',
      '復算句數',
      '救回句數',
      '救回率',
    ])
    // 全碼 / 簡碼指標攤平
    expect(摘要.全碼.每字按鍵).toBe(結果.全碼.每字按鍵)
    expect(摘要.全碼.選重率).toBe(結果.全碼.選重率)
    expect(摘要.全碼.每句選重分位).toEqual(結果.全碼.選重分佈.每句分位)
    expect(摘要.全碼.均衡度).toBe(結果.全碼.手别.均衡度)
    expect((摘要.全碼 as unknown as Record<string, unknown>).選重分佈).toBeUndefined()
    expect(摘要.使用詞表).toBe(結果.使用詞表)
    expect(摘要.缺字句數).toBe(結果.缺字句數)
    expect(摘要.算法版本).toBe(當前算法版本)

    // 摘要本身要能通過導入校驗
    const 導入 = 解析導入JSON(
      JSON.stringify({ ...合法方案骨架, 測評結果: { 字根手感, 整句測評: 摘要 } })
    )
    expect(導入.成功).toBe(true)
    if (導入.成功) {
      expect(導入.跳過的結果).toEqual([])
      expect(導入.測評結果.字根手感).toBeDefined()
      expect(導入.測評結果.整句測評).toBeDefined()
    }
  })

  it('字根手感為空 → 只跳過該類，不影響整份方案', () => {
    const 導入 = 解析導入JSON(
      JSON.stringify({
        ...合法方案骨架,
        測評結果: { 字根手感: { 各字頻: {} }, 鍵位熱力: { 全碼: { a: 1 } } },
      })
    )
    expect(導入.成功).toBe(true)
    if (導入.成功) {
      expect(導入.測評結果.字根手感).toBeUndefined()
      expect(導入.跳過的結果).toContain('字根手感')
      expect(導入.測評結果.鍵位熱力).toBeDefined()
    }
  })

  it('合併測評結果：字根手感按來源合併，整句測評整體覆蓋', () => {
    const 新手感 = {
      各字頻: {
        北語簡體字頻: { 全碼: 手感分項, 簡碼: 手感分項 },
        知乎簡體字頻: { 全碼: 手感分項, 簡碼: { ...手感分項, 差手感占比: 0.2 } },
      },
      更新時間: '2026-02-02T00:00:00.000Z',
    }
    const 合併 = 合併測評結果(
      { 字根手感, 整句測評: { 語料, 缺字句數: 5 } } as never,
      { 字根手感: 新手感, 整句測評: { 語料, 缺字句數: 0 } } as never
    ) as {
      字根手感?: { 各字頻: Record<string, unknown>; 更新時間?: string }
      整句測評?: { 缺字句數: number }
    }
    expect(Object.keys(合併.字根手感?.各字頻 ?? {}).sort()).toEqual([
      '北語簡體字頻',
      '知乎簡體字頻',
    ])
    // 新結果覆蓋同名來源
    const 手感 = 合併.字根手感
    if (!手感) throw new Error('應保留字根手感')
    const 知乎 = 手感.各字頻.知乎簡體字頻 as { 簡碼: { 差手感占比: number } }
    expect(知乎.簡碼.差手感占比).toBe(0.2)
    expect(合併.字根手感?.更新時間).toBe('2026-02-02T00:00:00.000Z')
    expect(合併.整句測評?.缺字句數).toBe(0)
  })

  it('合併測評結果：只有舊手感時原樣保留', () => {
    const 合併 = 合併測評結果({ 字根手感 } as never, { 鍵位熱力: { 全碼: { a: 1 } } } as never) as {
      字根手感?: { 各字頻: Record<string, unknown> }
      鍵位熱力?: unknown
    }
    expect(合併.字根手感?.各字頻.知乎簡體字頻).toBeDefined()
    expect(合併.鍵位熱力).toBeDefined()
  })
})
