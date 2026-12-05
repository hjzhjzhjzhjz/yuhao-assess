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

/** 字符級編輯距離：句準率只看整句對不對，這個看錯了幾個字 */
function 編輯距離(甲: string, 乙: string): number {
  const 甲字 = [...甲]
  const 乙字 = [...乙]
  if (!甲字.length) return 乙字.length
  if (!乙字.length) return 甲字.length
  let 上一行 = Array.from({ length: 乙字.length + 1 }, (_, i) => i)
  let 當前行 = new Array<number>(乙字.length + 1)
  for (let i = 1; i <= 甲字.length; i++) {
    當前行[0] = i
    for (let j = 1; j <= 乙字.length; j++) {
      const 同行 = 甲字[i - 1] === 乙字[j - 1] ? 0 : 1
      const 替換 = (上一行[j - 1] ?? 0) + 同行
      當前行[j] = Math.min((上一行[j] ?? 0) + 1, (當前行[j - 1] ?? 0) + 1, 替換)
    }
    const 臨時 = 上一行
    上一行 = 當前行
    當前行 = 臨時
  }
  return 上一行[乙字.length] ?? 乙字.length
}

/**
 * Wilson 95% 置信區間（百分數）
 *
 * 500 句報 100% 的下界只有 99.2%，5 萬句才是 99.9% 起——
 * 不給區間，小樣本的「全對」會被當成和全量同一個結論。
 */
function 威爾遜區間(成功: number, 總數: number): [number, number] {
  if (總數 <= 0) return [0, 0]
  const n = 總數
  const p = 成功 / n
  const z = 1.96
  const 分母 = 1 + (z * z) / n
  const 中心 = p + (z * z) / (2 * n)
  const 半寬 = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (中心 - 半寬) / 分母) * 100, Math.min(1, (中心 + 半寬) / 分母) * 100]
}

/** 最近秩分位數：p95/p99 比平均值更能暴露長尾 */
function 分位數(樣本: number[], 比例: number): number {
  if (!樣本.length) return 0
  const 排序 = [...樣本].sort((甲, 乙) => 甲 - 乙)
  const 位 = Math.min(排序.length - 1, Math.max(0, Math.ceil(比例 * 排序.length) - 1))
  return 排序[位] ?? 0
}

/** 句長分桶：長句一旦退化，整句平均會被短句掩蓋掉 */
const 句長分桶名 = ['4–9 字', '10–15 字', '16–21 字', '22 字以上'] as const

function 取句長桶(字數: number): number {
  if (字數 <= 9) return 0
  if (字數 <= 15) return 1
  if (字數 <= 21) return 2
  return 3
}

export interface 句準結果 {
  /** 參與解碼的句子數（已排除缺字句） */
  句數: number
  首準: number
  /** 原句排第一的比例，0–100 */
  首準率: number
  /** 句準率的 Wilson 95% 置信區間（百分數） */
  置信區間: [number, number]
  /** 首選與原句逐字比對的準確率，0–100：錯一句話不再一律算 0 */
  字準率: number
  錯字數: number
  字總數: number
  /** 平均名次；没排進候選的按 6 計 */
  平均名次: number
  /** 每句解碼耗時（毫秒） */
  耗時: { 均: number; p50: number; p95: number; p99: number; 最大: number }
  /** 按原句字數分桶，空桶已剔除 */
  句長分桶: { 名稱: string; 句數: number; 首準: number; 字準率: number }[]
  /** 碼表拼不出全碼、整句跳過的句數 */
  缺字句: number
  /** 原句 → 名次（1 起；没排進候選記 6） */
  名次表: Map<string, number>
  /** 没排第一的例句（最多 30 條） */
  錯例: { 句子: string; 碼: string; 首選: string; 名次: number; 字錯: number }[]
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
  let 錯字總數 = 0
  let 目標字總數 = 0
  let 缺字句 = 0
  let 已中止 = false
  const 名次表 = new Map<string, number>()
  const 錯例: 句準結果['錯例'] = []
  const 耗時樣本: number[] = []
  const 分桶 = 句長分桶名.map(名稱 => ({ 名稱, 句數: 0, 首準: 0, 錯字: 0, 字數: 0 }))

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
    const 起 = performance.now()
    const 候選 = 解碼器.解碼(碼, '', true, false)
    const 耗時 = performance.now() - 起
    const 首選 = 候選[0]?.文本 ?? ''
    const 位 = 候選.findIndex(候 => 候.文本 === 句)
    句數 += 1
    耗時樣本.push(耗時)

    // 字準率按「首選 vs 原句」的編輯距離算，長句錯一兩個字不至於和整句崩掉同罪
    const 字數 = [...句].length
    const 錯字 = 編輯距離(首選, 句)
    錯字總數 += 錯字
    目標字總數 += 字數
    const 桶 = 分桶[取句長桶(字數)]
    if (桶) {
      桶.句數 += 1
      桶.錯字 += 錯字
      桶.字數 += 字數
    }
    // 没排進候選的記 6：比任何正常名次都差，又不至於把平均名次拉得太偏
    const 名次 = 位 < 0 ? 6 : 位 + 1
    名次和 += 名次
    名次表.set(句, 名次)
    if (位 === 0) {
      首準 += 1
      if (桶) 桶.首準 += 1
    }
    if (錯例.length < 30 && 位 !== 0) {
      錯例.push({ 句子: 句, 碼, 首選, 名次, 字錯: 錯字 })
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
    置信區間: 威爾遜區間(首準, 句數),
    字準率: 目標字總數 > 0 ? Math.max(0, 1 - 錯字總數 / 目標字總數) * 100 : 0,
    錯字數: 錯字總數,
    字總數: 目標字總數,
    平均名次: 句數 > 0 ? 名次和 / 句數 : 0,
    耗時: {
      均: 句數 > 0 ? 耗時樣本.reduce((甲, 乙) => 甲 + 乙, 0) / 句數 : 0,
      p50: 分位數(耗時樣本, 0.5),
      p95: 分位數(耗時樣本, 0.95),
      p99: 分位數(耗時樣本, 0.99),
      最大: 耗時樣本.reduce((甲, 乙) => (乙 > 甲 ? 乙 : 甲), 0),
    },
    句長分桶: 分桶
      .filter(項 => 項.句數 > 0)
      .map(項 => ({
        名稱: 項.名稱,
        句數: 項.句數,
        首準: 項.首準,
        字準率: 項.字數 > 0 ? Math.max(0, 1 - 項.錯字 / 項.字數) * 100 : 0,
      })),
    缺字句,
    名次表,
    錯例,
    已中止,
  }
}
