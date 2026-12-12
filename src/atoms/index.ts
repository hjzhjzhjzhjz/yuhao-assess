/**
 * Jotai 原子狀態統一導出
 */

// 鍵間連擊分析原子狀態
export { 連擊分析原子狀態 } from './bigramAnalysis'
export type { 字頻表類型 } from './charFrequency'
// 字頻表原子狀態
export { 字頻表緩存原子狀態, 當前字頻表類型原子狀態 } from './charFrequency'
export type { CJK區塊數據型别, 字符集數據型别, 字符集記録型别 } from './charset'
// 字符集原子狀態
export { CJK區塊數據原子狀態, 字符集數據原子狀態 } from './charset'
export type { 碼表恢復信息, 編碼預覽項 } from './codeTable'
// 碼表相關原子狀態
export {
  原始碼表原子狀態,
  碼表元數據原子狀態,
  碼表加載中原子狀態,
  碼表原子狀態,
  碼表恢復信息原子狀態,
  碼表錯誤原子狀態,
  編碼預覽數據原子狀態,
  解析統計原子狀態,
} from './codeTable'
export type { 加載狀態型别, 數據加載狀態介面, 數據預加載狀態介面 } from './dataPreload'
// 數據預加載原子狀態
export { 所有數據已加載, 數據預加載狀態原子, 是否正在預加載, 核心數據已加載 } from './dataPreload'
export type {
  動態選重分析結果介面,
  動態選重結果介面,
  靜態重碼結果介面,
} from './dynamicDuplicate'
// 動態選重原子狀態
export { 動態選重分析原子狀態 } from './dynamicDuplicate'
// 當量表原子狀態
export { 當量表加載中原子狀態, 當量表原子狀態, 當量表錯誤原子狀態 } from './equivTable'
export type { 手感診斷結果介面 } from './fingeringDiagnosis'
// 字根手感診斷原子狀態
export { 手感診斷分析原子狀態 } from './fingeringDiagnosis'
export type { 鍵位熱力分析結果介面 } from './keyboardHeatmap'
// 鍵位熱力分析原子狀態
export { 鍵位熱力分析原子狀態 } from './keyboardHeatmap'
// 本地多方案管理原子狀態
export {
  本地方案列表原子狀態,
  生成克隆後綴,
  生成本地標識符,
  當前本地方案標識符原子狀態,
  選中對比本地方案標識符列表原子狀態,
} from './localSchemes'
// 應用設置原子狀態
export { 分析參數原子狀態, 設置原子狀態 } from './settings'
export type { 當量例字信息介面, 當量詳情數據介面, 速度當量分析結果介面 } from './speedEquivalent'
// 速度當量分析原子狀態
export { 當量詳情原子狀態, 速度當量分析原子狀態 } from './speedEquivalent'
