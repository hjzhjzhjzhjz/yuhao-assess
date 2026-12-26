/**
 * 方案對比頁「整句測評」的派生指標（純函式，便於與整句測評頁口徑對齊及單測）
 *
 * 内置方案 JSON 的摘要是歷史靜態檔，衹存了可編碼句準率（分母 = 可編碼句數），
 * 没有「嚴格句準率」字段；這裏用同份摘要自帶的「句數 + 缺字句數」直接補算，
 * 不必重跑 17 份方案即可讓缺字句計入失敗，與 nova-eval.score 對齊。
 */

import type { 整句測評摘要介面 } from '@/services/sentenceEvaluationService'

/** Wilson 95% 置信區間（百分數），與 sentenceEngine/index.ts::威爾遜區間 同式 */
export function 威爾遜區間(成功: number, 總數: number): [number, number] {
  if (總數 <= 0) return [0, 0]
  const n = 總數
  const p = 成功 / n
  const z = 1.96
  const 分母 = 1 + (z * z) / n
  const 中心 = p + (z * z) / (2 * n)
  const 半寬 = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (中心 - 半寬) / 分母) * 100, Math.min(1, (中心 + 半寬) / 分母) * 100]
}

/** 可編碼句準率：缺字句不計入分母 */
export function 取可編碼句準率(摘要: 整句測評摘要介面 | null | undefined): number | undefined {
  return 摘要?.句準?.首準率
}

/** 嚴格句準率：缺字句計失敗，分母 = 可編碼句數 + 缺字句數 */
export function 取嚴格句準率(摘要: 整句測評摘要介面 | null | undefined): number | undefined {
  if (!摘要?.句準) return undefined
  const { 句數, 首準率 } = 摘要.句準
  const 總句數 = 句數 + (摘要.缺字句數 ?? 0)
  if (總句數 <= 0) return undefined
  return (首準率 * 句數) / 總句數
}

/** 可編碼句準率的 Wilson 95% CI：摘要直接保留了引擎算好的區間 */
export function 取可編碼置信區間(
  摘要: 整句測評摘要介面 | null | undefined
): [number, number] | null {
  return 摘要?.句準?.置信區間 ?? null
}

/** 嚴格句準率的 Wilson 95% CI：按嚴格分母重算 */
export function 取嚴格置信區間(摘要: 整句測評摘要介面 | null | undefined): [number, number] | null {
  if (!摘要?.句準) return null
  const { 句數, 首準率 } = 摘要.句準
  const 總句數 = 句數 + (摘要.缺字句數 ?? 0)
  if (總句數 <= 0) return null
  return 威爾遜區間((首準率 / 100) * 句數, 總句數)
}

/**
 * 該列是否值得標緑「最優」：至少兩個方案且有實際差異。
 * 全列同值（例如内置歷史摘要的搜索誤差救回率全部為 0）時所有行都是最優，
 * 標緑反而製造「全體最優」的假象，故一律不標。
 */
export function 是否標緑最優(有效數值: readonly number[]): boolean {
  if (有效數值.length < 2) return false
  return Math.max(...有效數值) !== Math.min(...有效數值)
}

/** 兩個置信區間是否重疊（重疊則「最優」不能視為統計顯著） */
export function 置信區間重疊(甲: [number, number] | null, 乙: [number, number] | null): boolean {
  if (!甲 || !乙) return false
  return 甲[0] <= 乙[1] && 乙[0] <= 甲[1]
}
