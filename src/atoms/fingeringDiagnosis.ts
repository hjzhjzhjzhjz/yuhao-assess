/**
 * 字根手感診斷結果的 Atom 狀態管理
 *
 * 只存診斷結果（全碼／簡碼兩份分項）；鍵對明細的具體字符列表
 * 隨結果一起存，供「查看示例字符」的 Modal 直接取用，不重算。
 */
import { atomWithStorage } from 'jotai/utils'
import type { 手感診斷分項 } from '../services/fingeringDiagnosisService'

/** 字根手感診斷結果介面。 */
export interface 手感診斷結果介面 {
  /** 選用的字頻來源名稱。 */
  字頻來源: string
  /** 全碼手感診斷。 */
  全碼: 手感診斷分項
  /** 簡碼手感診斷。 */
  簡碼: 手感診斷分項
  更新時間?: string
}

/**
 * 字根手感診斷結果。
 * 持久化到 localStorage，與其餘分析結果一致：方案和碼表刷新後無從重算時留住結果。
 */
export const 手感診斷分析原子狀態 = atomWithStorage<手感診斷結果介面 | null>(
  '字根手感診斷分析',
  null
)
