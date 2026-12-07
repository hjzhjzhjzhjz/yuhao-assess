/**
 * beam 截斷的等價性：固定大小堆必須給出與「全排 + slice」完全相同的序列，
 * 包括同分同名次同文本時按原順序保留（V8 sort 是穩定排序）。
 */
import { describe, expect, it } from 'bun:test'
import { 整句解碼器 } from '../src/services/sentenceEngine/decoder.ts'
import { 整句詞圖 } from '../src/services/sentenceEngine/lexicon.ts'

const 建解碼器 = () =>
  new 整句解碼器(
    // 取前N 不碰語言模型，空殼即可
    {} as never,
    整句詞圖.解析('人\tabc')
  )

describe('beam top-k 堆截斷', () => {
  it('與全排 + slice 逐項一致（含同分項的穩定順序）', () => {
    const 解碼器 = 建解碼器()
    const 狀態 = Array.from({ length: 500 }, (_, i) => ({
      分數: -20 + (i % 37) * 0.25,
      最大名次: 1 + (i % 5),
      文本: `字${i % 11}`,
    }))
    ;(解碼器 as unknown as { 取狀態: (n: number) => unknown }).取狀態 = (n: number) => 狀態[n]
    ;(解碼器 as unknown as { 比較: (a: number, b: number) => number }).比較 = (a, b) => {
      const 甲 = 狀態[a] as (typeof 狀態)[number]
      const 乙 = 狀態[b] as (typeof 狀態)[number]
      if (甲.分數 === 乙.分數) {
        if (甲.最大名次 !== 乙.最大名次) return 甲.最大名次 - 乙.最大名次
        return 甲.文本 < 乙.文本 ? -1 : 甲.文本 > 乙.文本 ? 1 : 0
      }
      return 乙.分數 - 甲.分數
    }

    for (const limit of [1, 7, 48, 200]) {
      const 原 = Array.from({ length: 狀態.length }, (_, i) => i)
      const 期望 = [...原]
        .sort(
          (a, b) =>
            (
              解碼器 as never as {
                比較: (a: number, b: number) => number
              }
            ).比較(a, b) || a - b
        )
        .slice(0, limit)
      const 實得 = (
        解碼器 as never as {
          取前N: (項列: number[], n: number) => number[]
        }
      ).取前N(原, limit)
      expect(實得).toEqual(期望)
    }
  })

  it('未超限時也返回排序副本，不改動傳入陣列', () => {
    const 解碼器 = 建解碼器()
    const 狀態 = Array.from({ length: 12 }, (_, i) => ({ 分數: -i, 最大名次: 1, 文本: `字${i}` }))
    ;(解碼器 as unknown as { 取狀態: (n: number) => unknown }).取狀態 = (n: number) => 狀態[n]
    ;(解碼器 as unknown as { 比較: (a: number, b: number) => number }).比較 = (a, b) => b - a
    const 原 = Array.from({ length: 12 }, (_, i) => i)
    const 實得 = (
      解碼器 as never as {
        取前N: (項列: number[], n: number) => number[]
      }
    ).取前N(原, 48)
    expect(實得).toEqual([...原].reverse())
    expect(實得).not.toBe(原)
  })
})
