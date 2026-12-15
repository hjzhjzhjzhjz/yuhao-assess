/**
 * 本輪新增的口径測試：
 * - 手指分佈 / 左右手均衡
 * - 4-gram delta 只重排 top5，不影響主指標
 * - 逐鍵熱路徑（LM 查表快取）不改變解碼結果
 */

import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  建立4gramDelta表,
  整句解碼器,
  type 整句解碼器 as 整句解碼器型别,
  整句詞圖,
  整句語言模型,
  評估句準率,
} from '../src/services/sentenceEngine'
import { 計算整句測評 } from '../src/services/sentenceEvaluationService'
import type { 處理後的碼表結果介面 } from '../src/types'

const 碼表 = {
  全碼表: new Map([
    ['甲', ['a']],
    ['乙', [';']],
    ['丙', ['f']],
    ['丁', ['j']],
    ['戊', ['d']],
  ]),
  簡碼表: new Map([
    ['甲', ['a']],
    ['乙', [';']],
    ['丙', ['f']],
    ['丁', ['j']],
    ['戊', ['d']],
  ]),
  全碼加選重鍵表: new Map([
    ['甲', ['a']],
    ['乙', [';']],
    ['丙', ['f']],
    ['丁', ['j']],
    ['戊', ['d']],
  ]),
  簡碼加選重鍵表: new Map([
    ['甲', ['a']],
    ['乙', [';']],
    ['丙', ['f']],
    ['丁', ['j']],
    ['戊', ['d']],
  ]),
} as unknown as 處理後的碼表結果介面

describe('手指分佈 / 鍵法', () => {
  test('按真實鍵流統計每指鍵數，左右手均衡按 Hime 公式', () => {
    // 甲乙丙丁 → a ; f j：左手 2（a/f），右手 2（;/j），均衡 100
    const 結果 = 計算整句測評(碼表, ['甲乙丙丁'])
    const 指 = new Map(結果.全碼.手指分佈.map(項 => [項.手指, 項]))
    expect(指.get('左小指')?.鍵數).toBe(1)
    expect(指.get('右小指')?.鍵數).toBe(1)
    expect(指.get('左食指')?.鍵數).toBe(1)
    expect(指.get('右食指')?.鍵數).toBe(1)
    expect(結果.全碼.手别.左鍵).toBe(2)
    expect(結果.全碼.手别.右鍵).toBe(2)
    expect(結果.全碼.手别.均衡度).toBe(100)

    // 只用左手：均衡度降到 0
    const 偏 = 計算整句測評(碼表, ['甲丙甲丙'])
    expect(偏.全碼.手别.右鍵).toBe(0)
    expect(偏.全碼.手别.均衡度).toBe(0)
  })
})

describe('逐鍵熱路徑', () => {
  test('LM 查表快取不改變候選與分數（與優化前金色值逐位一致）', () => {
    const 模型 = 整句語言模型.讀取(
      new Uint8Array(readFileSync(join(import.meta.dir, '../public/data/sentence-ngram-small.hng')))
    )
    const 小碼表 = new Map<string, string[]>([
      ['中', ['ab']],
      ['文', ['cd']],
      ['測', ['ef']],
      ['試', ['gh']],
      ['界', ['op']],
      ['中文', ['abr']],
      ['测试', ['efs']],
      ['世界', ['mnu']],
    ])
    const 詞圖 = 整句詞圖.由碼表(小碼表)
    const 解碼器 = new 整句解碼器(模型, 詞圖)
    const 一次 = 解碼器.解碼('abefgh', '', true, true)
    const 再次 = 解碼器.解碼('abefgh', '', true, true)
    expect(一次.map(候 => [候.文本, 候.分數, 候.置信])).toEqual(
      再次.map(候 => [候.文本, 候.分數, 候.置信])
    )
    expect(一次[0]?.文本).toBe('中測試')
    expect(一次[0]?.分數).toBeCloseTo(-34.5301, 3)
    expect(一次[0]?.置信).toBeCloseTo(-34.5301, 3)
  })
})

describe('4-gram delta 重排', () => {
  test('取值按滑動四元組累加，缺失記 0', () => {
    const 表 = 建立4gramDelta表([
      ['甲乙丙丁', 2],
      ['乙丙丁戊', -0.5],
    ])
    expect(表.取值('甲乙丙丁')).toBeCloseTo(2)
    expect(表.取值('甲乙丙丁戊')).toBeCloseTo(1.5)
    expect(表.取值('甲甲甲甲')).toBe(0)
  })

  test('只重排 top5；主指標不變，對比指標記録變對句', async () => {
    const 假解碼器 = {
      解碼含證據: () => ({
        候選: [
          { 文本: '甲乙丙戊', 分段: '', 分數: 11, 置信: 0, 最大名次: 1, 邊數: 1, 邊界: [] },
          { 文本: '甲乙丙丁', 分段: '', 分數: 10, 置信: 0, 最大名次: 1, 邊數: 1, 邊界: [] },
        ],
        證據: {
          prefixes: [],
          mergedIncompleteTail: false,
          neutralLowConfidence: false,
          confidenceTruncated: false,
        },
      }),
      解碼: () => [],
    } as unknown as 整句解碼器

    const 結果 = await 評估句準率(假解碼器, 碼表, ['甲乙丙丁'], {
      delta表: 建立4gramDelta表([['甲乙丙丁', 3]]),
    })
    expect(結果.首準率).toBe(0) // 主口徑仍按原排序
    expect(結果.delta表命中).toBe(true)
    expect(結果.delta重排?.重排前句準率).toBe(0)
    expect(結果.delta重排?.重排後句準率).toBe(100)
    expect(結果.delta重排?.變對句數).toBe(1)
    expect(結果.delta重排?.變錯句數).toBe(0)
    expect(結果.delta重排?.Delta命中候選數).toBeGreaterThan(0)
    expect(結果.delta重排?.變動例[0]?.新位次).toBe(1)
  })

  test('分母與主指標一致：只有一個候選的句子也計入對比', async () => {
    const 單一與多候選解碼器 = {
      解碼: (碼: string) =>
        碼 === 'a;fj'
          ? [
              { 文本: '甲乙丙戊', 分段: '', 分數: 11, 置信: 0, 最大名次: 1, 邊數: 1, 邊界: [] },
              { 文本: '甲乙丙丁', 分段: '', 分數: 10, 置信: 0, 最大名次: 1, 邊數: 1, 邊界: [] },
            ]
          : 碼 === 'dd'
            ? [{ 文本: '戊戊', 分段: '', 分數: 5, 置信: 0, 最大名次: 1, 邊數: 1, 邊界: [] }]
            : [],
      解碼含證據: () => ({ 候選: [], 證據: { prefixes: [] } }),
    } as unknown as 整句解碼器

    const 結果 = await 評估句準率(單一與多候選解碼器, 碼表, ['甲乙丙丁', '戊戊'], {
      提前上屏上限: 0,
      delta表: 建立4gramDelta表([['甲乙丙丁', 3]]),
    })
    expect(結果.delta重排?.句數).toBe(2)
    expect(結果.delta重排?.重排前句準率).toBe(50)
    expect(結果.delta重排?.重排後句準率).toBe(100)
    expect(結果.delta重排?.變對句數).toBe(1)
    expect(結果.delta重排?.變錯句數).toBe(0)
  })
})
