/**
 * 人體工學指標服務
 *
 * 複用 `@forfudan/yuhao-metrics` 的 Rust/wasm 實現，避免頁面再寫一份手指評分公式。
 * 傳入的碼表必須已經折算過選重鍵——包裏的 ergo 函數不喫 selectionKeys。
 */
import { calculateErgoScore, calculateSingleHandMass } from '@forfudan/yuhao-metrics'
import type { 處理後的碼表結果介面 } from '../types'

export interface 人體工學指標 {
  /** 全碼按字根手感剖面評分 */
  全碼評分: number
  /** 簡碼按簡碼手感剖面評分 */
  簡碼評分: number
  /** 全碼單手長碼的加權質量；字頻歸一化時即比例 */
  單手率: number
}

export async function 計算人體工學指標(
  碼表: 處理後的碼表結果介面,
  字頻: Record<string, number>
): Promise<人體工學指標> {
  const [全碼評分, 簡碼評分, 單手率] = await Promise.all([
    calculateErgoScore(碼表.全碼加選重鍵表, 字頻, 'zigen'),
    calculateErgoScore(碼表.簡碼加選重鍵表, 字頻, 'shortCode'),
    calculateSingleHandMass(碼表.全碼加選重鍵表, 字頻),
  ])

  return { 全碼評分, 簡碼評分, 單手率 }
}
