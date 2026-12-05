/**
 * 形碼整句引擎：裝配 + 句準率測評
 *
 * 模型是内置的緊湊 HFNGMF v1（由 `scripts/生成整句模型.mts` 從 5 萬句語料訓練），
 * 詞圖由當前載入的碼表 + 字頻/詞頻建成，兩者一起交給 beam 解碼器。
 * 對外只暴露「整句逐字全碼連打」的句準率評估——這是整句測評頁唯一要用的能力。
 */

import type { 處理後的碼表結果介面 } from '../../types'
import { 公開路徑 } from '../../utils/publicPath'
import { 讓出主線程 } from '../../utils/yieldToMain'
import { 整句解碼器 } from './decoder'
import { 整句語言模型 } from './hfngmf'
import { 整句詞圖 } from './lexicon'

export type { 整句候選 } from './decoder'
export { 整句解碼器 } from './decoder'
export type { 模型信息介面 } from './hfngmf'
export { 整句語言模型, 模型讀取錯誤 } from './hfngmf'
export type { 詞圖邊 } from './lexicon'
export { 整句詞圖 } from './lexicon'

/** 内置模型路徑（相對站點根） */
export const 内置模型文件 = '/data/sentence-ngram-small.hng'

let 模型緩存: Promise<整句語言模型> | null = null

/** 按需加載内置整句模型（模塊級緩存，多頁共用一次下載） */
export function 加載内置整句模型(): Promise<整句語言模型> {
  if (!模型緩存) {
    模型緩存 = (async () => {
      const 響應 = await fetch(公開路徑(内置模型文件))
      if (!響應.ok) throw new Error(`整句模型加載失敗：HTTP ${響應.status}`)
      const 緩衝 = await 響應.arrayBuffer()
      return 整句語言模型.讀取(new Uint8Array(緩衝))
    })()
    模型緩存.catch(() => {
      模型緩存 = null
    })
  }
  return 模型緩存
}

export interface 整句引擎 {
  模型: 整句語言模型
  詞圖: 整句詞圖
  解碼器: 整句解碼器
}

/** 由碼表建引擎；詞圖按字頻/詞頻排序，同碼首選落在常用字 */
export function 建立整句引擎(
  模型: 整句語言模型,
  碼表: 處理後的碼表結果介面,
  字頻?: Record<string, number>,
  詞頻?: Record<string, number>
): 整句引擎 {
  const 詞圖 = 整句詞圖.由碼表(碼表.全碼表, 碼表.詞語全碼加選重鍵表, 詞頻, 字頻)
  return { 模型, 詞圖, 解碼器: new 整句解碼器(模型, 詞圖) }
}

/** 逐字全碼連打的鍵流（與 Hime 評測口徑一致，不含上屏與選重鍵） */
export function 取逐字全碼(句: string, 碼表: 處理後的碼表結果介面): string | null {
  let 碼 = ''
  for (const 字 of 句) {
    const 組 = 碼表.全碼表.get(字)
    const 原 = 組?.[0]
    if (!原) return null
    const 純 = 原.replace(/[0-9]+$/, '').replace(/_+$/, '')
    if (!純) return null
    碼 += 純
  }
  return 碼 || null
}

export interface 句準結果 {
  /** 參與解碼的句子數（已排除缺字句） */
  句數: number
  首準: number
  /** 原句排第一的比例，0–100 */
  首準率: number
  /** 平均名次；没排進候選的按 6 計 */
  平均名次: number
  /** 碼表拼不出全碼、整句跳過的句數 */
  缺字句: number
  /** 原句 → 名次（1 起；没排進候選記 6） */
  名次表: Map<string, number>
  /** 没排第一的例句（最多 30 條） */
  錯例: { 句子: string; 碼: string; 首選: string; 名次: number }[]
  /** 用户中途按了停止：此時各項統計只含已解碼的那部分句子 */
  已中止: boolean
}

export interface 句準選項 {
  /** 只測前 N 句，默認全部 */
  上限?: number
  /** 每跑多少毫秒讓出一次主線程，默認 40ms（約兩帧多，够穩又不至於太慢） */
  每片毫秒?: number
  /** 讓出時報告一次進度（完成句數 / 總句數） */
  回調?: (完成: number, 總數: number) => void
  /** 每片問一次是否該停：返回 true 就中止，保留已算完的部分結果 */
  應中止?: () => boolean
}

/** 用真解碼器跑句準率：整句逐字全碼連打，看原句在候選裏排第幾 */
export async function 評估句準率(
  解碼器: 整句解碼器,
  碼表: 處理後的碼表結果介面,
  句子列: string[],
  選項: 句準選項 = {}
): Promise<句準結果> {
  const 總 = Math.min(選項.上限 ?? 句子列.length, 句子列.length)
  const 每片毫秒 = 選項.每片毫秒 ?? 40
  let 句數 = 0
  let 首準 = 0
  let 名次和 = 0
  let 缺字句 = 0
  let 已中止 = false
  const 名次表 = new Map<string, number>()
  const 錯例: 句準結果['錯例'] = []

  /* 按時間切片而不是按句數：不同碼表/句長下每句 0.1–3ms 都有可能，
     固定 60 句一批在這種 12 萬字碼表上就是一次 100ms 的長任務，頁面會頓。 */
  let 片開始 = performance.now()
  if (選項.應中止?.()) 已中止 = true

  for (let i = 0; i < 總 && !已中止; i++) {
    const 句 = (句子列[i] ?? '').trim()
    if (!句) continue
    const 碼 = 取逐字全碼(句, 碼表)
    if (!碼) {
      缺字句 += 1
      continue
    }
    // 只要候選與名次，不需要自動上屏的後驗證據——那部分佔解碼一成以上的時間
    const 候選 = 解碼器.解碼(碼, '', true, false)
    const 位 = 候選.findIndex(候 => 候.文本 === 句)
    句數 += 1
    // 没排進候選的記 6：比任何正常名次都差，又不至於把平均名次拉得太偏
    const 名次 = 位 < 0 ? 6 : 位 + 1
    名次和 += 名次
    名次表.set(句, 名次)
    if (位 === 0) 首準 += 1
    if (錯例.length < 30 && 位 !== 0) {
      錯例.push({ 句子: 句, 碼, 首選: 候選[0]?.文本 ?? '', 名次 })
    }

    if (performance.now() - 片開始 >= 每片毫秒) {
      選項.回調?.(i + 1, 總)
      await 讓出主線程()
      if (選項.應中止?.()) {
        已中止 = true
        break
      }
      片開始 = performance.now()
    }
  }
  // 中止時不要把進度條補到 100%：停在真正算到的位置更誠實
  if (!已中止) 選項.回調?.(總, 總)

  return {
    句數,
    首準,
    首準率: 句數 > 0 ? (首準 / 句數) * 100 : 0,
    平均名次: 句數 > 0 ? 名次和 / 句數 : 0,
    缺字句,
    名次表,
    錯例,
    已中止,
  }
}
