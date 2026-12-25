/**
 * 靜態重碼明細服務
 *
 * 把靜態重碼頁表格中的數字還原成可查詢的漢字：
 * 按「字集 × 碼表類型（全碼／簡碼）」分組，産出重碼組、重碼字與選重字。
 * 口徑與 `@forfudan/yuhao-metrics` 的 `static_duplicates` 完全一致：
 * - 只統計碼表内且屬於該字集的字符；每字取 `codes[0]` 作爲編碼；
 * - 重碼組 = 同編碼的字數 ≥ 2；重碼字數 = 所有重碼組的字數之和；
 * - 選重個數 = Σ(組内字數 − 1)，組内第一個字（碼表順序）視爲首選，其餘爲選重字。
 */
import type { 碼表型别 } from '../types/index'
import type { 累積漢字集名稱型别 } from './charsetService'
import { 取字符集映射 } from './duplicateAnalysisService'

export type 碼表類型 = '全碼' | '簡碼'

export interface 重碼組明細 {
  編碼: string
  漢字: string[]
  /** 組内除首位外的字（首位按碼表順序默認首選） */
  選重字: string[]
}

export interface 靜態重碼明細 {
  字集名稱: 累積漢字集名稱型别
  碼表類型: 碼表類型
  全部字符數: number
  重碼組: 重碼組明細[]
  重碼字數: number
  重碼組數: number
  選重個數: number
}

export interface 單字重碼查詢 {
  字: string
  編碼: string | null
  在字集中: boolean
  是否重碼: boolean
  是否選重: boolean
  同碼字: string[]
}

const 明細快取 = new WeakMap<碼表型别, Map<string, 靜態重碼明細>>()

/** 計算（或使用快取）某字集、某碼表類型的靜態重碼明細 */
export async function 計算靜態重碼明細(
  碼表: 碼表型别,
  字集名稱: 累積漢字集名稱型别,
  碼表類型: 碼表類型
): Promise<靜態重碼明細> {
  const 快取鍵 = `${字集名稱}|${碼表類型}`
  let 按鍵快取 = 明細快取.get(碼表)
  if (!按鍵快取) {
    按鍵快取 = new Map()
    明細快取.set(碼表, 按鍵快取)
  }
  const 既有 = 按鍵快取.get(快取鍵)
  if (既有) return 既有

  const 字符集 = (await 取字符集映射(碼表)).get(字集名稱) ?? new Set<string>()
  const 分組 = new Map<string, string[]>()
  let 全部字符數 = 0

  for (const [字, codes] of 碼表) {
    if (!字符集.has(字)) continue
    const 編碼 = codes[0]
    if (編碼 === undefined) continue
    全部字符數++
    let 組 = 分組.get(編碼)
    if (!組) {
      組 = []
      分組.set(編碼, 組)
    }
    組.push(字)
  }

  const 重碼組: 重碼組明細[] = []
  for (const [編碼, 漢字] of 分組) {
    if (漢字.length < 2) continue
    重碼組.push({ 編碼, 漢字, 選重字: 漢字.slice(1) })
  }
  // 重碼多的排在前面，方便定位熱點；同組大小按編碼排序，結果穩定
  重碼組.sort((a, b) => b.漢字.length - a.漢字.length || a.編碼.localeCompare(b.編碼))

  const 明細: 靜態重碼明細 = {
    字集名稱,
    碼表類型,
    全部字符數,
    重碼組,
    重碼字數: 重碼組.reduce((和, 組) => 和 + 組.漢字.length, 0),
    重碼組數: 重碼組.length,
    選重個數: 重碼組.reduce((和, 組) => 和 + 組.選重字.length, 0),
  }
  按鍵快取.set(快取鍵, 明細)
  return 明細
}

/** 按輸入漢字查詢其在指定字集／碼表下的編碼與重碼組 */
export async function 查詢漢字重碼(
  碼表: 碼表型别,
  字集名稱: 累積漢字集名稱型别,
  碼表類型: 碼表類型,
  查詢字串: string
): Promise<單字重碼查詢[]> {
  const [明細, 字符集] = await Promise.all([
    計算靜態重碼明細(碼表, 字集名稱, 碼表類型),
    取字符集映射(碼表),
  ])
  const 字集 = 字符集.get(字集名稱) ?? new Set<string>()
  const 編碼By字 = new Map<string, string>()
  for (const [字, codes] of 碼表) {
    const 編碼 = codes[0]
    if (編碼 !== undefined) 編碼By字.set(字, 編碼)
  }
  const 組By編碼 = new Map(明細.重碼組.map(組 => [組.編碼, 組]))
  const 去重字 = [...new Set([...查詢字串].filter(字 => !/\s/u.test(字)))]

  return 去重字.map(字 => {
    const 編碼 = 編碼By字.get(字) ?? null
    const 組 = 編碼 !== null ? 組By編碼.get(編碼) : undefined
    return {
      字,
      編碼,
      在字集中: 字集.has(字),
      是否重碼: 組 !== undefined,
      是否選重: 組?.選重字.includes(字) ?? false,
      同碼字: 組?.漢字 ?? [],
    }
  })
}
