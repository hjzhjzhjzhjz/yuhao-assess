/**
 * 服務模塊統一導出
 */

// 處理後的碼表結果類型從 types 導入
export type { 處理後的碼表結果介面 } from '../types'
// 導出字頻表服務
export { 字頻表服務類别 } from './charFrequencyService'
// 導出字符集服務
export {
  charsetInfo,
  getCharsetSize,
  getTheoreticalCharsetSize,
  isInCJKToA,
  isInCJKToB,
  isInCJKToBasic,
  isInCJKToC,
  isInCJKToD,
  isInCJKToE,
  isInCJKToF,
  isInCJKToG,
  isInCJKToH,
  isInCJKToI,
  isInGB2312,
  isInGuozi,
  漢字集檢查器映射,
  過濾自定義字符集,
} from './charsetService'
// 導出碼表服務（統一服務）
export {
  清理碼表,
  type 清理結果,
  獲取碼表統計,
  type 碼表清理選項,
  碼表處理服務,
  碼表處理服務實例,
  type 碼表處理選項介面,
  驗證碼表,
} from './codeTableService'
// 導出數據服務
export {
  clearFrequencyCharsCache,
  getFrequencyCharsUnion,
  加載北語簡體字頻,
  加載所有字頻數據,
  加載當量表,
  加載知乎簡體字頻,
  加載臺標繁體字頻,
  計算繁簡聯合字頻,
} from './dataService'
// 重碼分析服務
export {
  type 某字符集的重碼數據介面,
  計算動態選重率,
  計算原始碼表的動態選重率,
  計算某字符集的重碼數據,
  計算靜態重碼數,
} from './duplicateAnalysisService'
// 導出當量表服務
export { 當量表服務實例, 當量表服務類 } from './equivTableService'
// 字根手感診斷服務
export {
  判定差手感,
  取指法集合,
  差手感權重,
  差手感説明,
  type 差手感類别,
  差手感類别列表,
  type 手感診斷分項,
  type 手感鍵對明細,
  type 手感類别統計,
  診斷碼表手感,
  type 鍵對字符明细,
} from './fingeringDiagnosisService'
// 導出簡碼效率服務
export { 計算指定字頻下之簡碼效率 } from './shortCodeEfficiencyService'
// 速度分析服務
export {
  從碼表計算加權速度當量,
  從編碼對頻率計算加權速度當量,
  計算編碼對頻率,
} from './speedEquivalentService'
// 導出UI服務
export { formatEquiv, formatNumber, formatRate, getCharacterTooltip } from './uiService'
