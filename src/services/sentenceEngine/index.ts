/**
 * 形碼整句引擎的裝配與測評
 *
 * 模型是内置的緊湊 HFNGMF v1（由 `scripts/生成整句模型.mts` 從 5 萬句語料訓練），
 * 詞圖由當前載入的碼表 + 字頻/詞頻建成，兩者一起交給 beam 解碼器。
 */

import type { 處理後的碼表結果介面 } from '../../types'
import { 公開路徑 } from '../../utils/publicPath'
import { 整句自動上屏 } from './autoCommit'
import { 整句解碼器 } from './decoder'
import { 整句語言模型 } from './hfngmf'
import { 整句詞圖 } from './lexicon'
import { 用户語言模型 } from './userModel'

export type { 自動上屏結果 } from './autoCommit'
export { 整句自動上屏, 自動上屏鍵流上限 } from './autoCommit'
export type {
  前綴證據,
  整句候選,
  早期證據,
  用户語言模型 as 用户模型介面,
  解碼結果,
} from './decoder'
export { 整句解碼器 } from './decoder'
export type { 模型信息介面 } from './hfngmf'
export { 整句語言模型, 模型讀取錯誤 } from './hfngmf'
export type { 詞圖邊 } from './lexicon'
export { 整句詞圖 } from './lexicon'
export type { 用户條目, 用户統計, 用户表類别, 編緝請求 } from './userModel'
export { 用户語言模型 } from './userModel'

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
  自動上屏: 整句自動上屏
}

/** 由碼表建引擎；詞圖按字頻/詞頻排序，同碼首選落在常用字 */
export function 建立整句引擎(
  模型: 整句語言模型,
  碼表: 處理後的碼表結果介面,
  字頻?: Record<string, number>,
  詞頻?: Record<string, number>,
  用户?: 用户語言模型 | null
): 整句引擎 {
  const 詞圖 = 整句詞圖.由碼表(碼表.全碼表, 碼表.詞語全碼加選重鍵表, 詞頻, 字頻)
  const 解碼器 = new 整句解碼器(模型, 詞圖, 用户 ?? null)
  return { 模型, 詞圖, 解碼器, 自動上屏: new 整句自動上屏(解碼器) }
}

/** 逐字全碼連打的鍵流（與 Hime 評測口徑一致） */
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
  句數: number
  首準: number
  前五: number
  首準率: number
  前五率: number
  /** 没進前五按 6 計的平均名次 */
  平均名次: number
  /** 被跳過的句子（碼表缺字） */
  缺字句: number
  樣例: { 句子: string; 碼: string; 首選: string; 名次: number }[]
}

/** 用真解碼器跑句準率：整句逐字全碼連打，看原句在候選裏排第幾 */
export async function 評估句準率(
  解碼器: 整句解碼器,
  碼表: 處理後的碼表結果介面,
  句子列: string[],
  選項: { 上限?: number; 每批?: number; 回調?: (完成: number, 總數: number) => void } = {}
): Promise<句準結果> {
  const 總 = Math.min(選項.上限 ?? 句子列.length, 句子列.length)
  const 每批 = 選項.每批 ?? 60
  let 句數 = 0
  let 首準 = 0
  let 前五 = 0
  let 名次和 = 0
  let 缺字句 = 0
  const 樣例: 句準結果['樣例'] = []

  for (let i = 0; i < 總; i++) {
    const 句 = (句子列[i] ?? '').trim()
    if (!句) continue
    const 碼 = 取逐字全碼(句, 碼表)
    if (!碼) {
      缺字句 += 1
      continue
    }
    const 候選 = 解碼器.解碼(碼, '', true)
    const 位 = 候選.findIndex(候 => 候.文本 === 句)
    句數 += 1
    const 名次 = 位 < 0 ? 6 : 位 + 1
    名次和 += 名次
    if (位 === 0) 首準 += 1
    if (位 >= 0 && 位 < 5) 前五 += 1
    if (樣例.length < 30 && 位 !== 0) {
      樣例.push({ 句子: 句, 碼, 首選: 候選[0]?.文本 ?? '', 名次 })
    }
    if (i % 每批 === 0) {
      選項.回調?.(i, 總)
      await new Promise(解決 => setTimeout(解決, 0))
    }
  }
  選項.回調?.(總, 總)

  return {
    句數,
    首準,
    前五,
    首準率: 句數 > 0 ? (首準 / 句數) * 100 : 0,
    前五率: 句數 > 0 ? (前五 / 句數) * 100 : 0,
    平均名次: 句數 > 0 ? 名次和 / 句數 : 0,
    缺字句,
    樣例,
  }
}
