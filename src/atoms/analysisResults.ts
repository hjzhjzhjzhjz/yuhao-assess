import { 動態選重分析原子狀態 } from './dynamicDuplicate'
import { 鍵位熱力分析原子狀態 } from './keyboardHeatmap'
import { 簡碼效率分析原子狀態 } from './shortCodeEfficiency'
import { 速度當量分析原子狀態 } from './speedEquivalent'
import { 靜態重碼分析原子狀態 } from './staticDuplicate'

/**
 * 五類測評結果原子（鍵名與導出 JSON 的 `測評結果` 字段一致）。
 * 補算完備判斷、批量讀取等共用一份，免得多處各列一遍。
 */
export const 測評結果原子表 = {
  靜態重碼分析: 靜態重碼分析原子狀態,
  動態選重分析: 動態選重分析原子狀態,
  速度當量分析: 速度當量分析原子狀態,
  簡碼效率分析: 簡碼效率分析原子狀態,
  鍵位熱力: 鍵位熱力分析原子狀態,
} as const
