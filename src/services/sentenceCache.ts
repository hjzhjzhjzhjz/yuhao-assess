/**
 * 整句測評結果緩存（IndexedDB）
 *
 * 默認跑 nova-eval 5,736 句要 6–8 秒；同一碼表／語料／參數反覆進頁時重算没有意義。
 * 這裏把完整結果（含逐句明細、manifest）按「碼表結構指紋 + 語料哈希 + 領域標籤 +
 * 方案 + 選重鍵表 + 當量表命中 + 算法版本」緩存，命中即秒開。
 *
 * 語料哈希與 manifest 用的是句子序列哈希，不含領域標籤；這裏補上領域哈希，
 * 否則同一批句子换一套領域標註時，「按領域」表會沿用舊結果。
 *
 * 緩存是加分項：隱私模式、配額不足、IndexedDB 不可用時一律靜默失敗，
 * 頁面照常重算。最多保留最近 6 輪，避免逐句明細把瀏覽器配額喫滿。
 */

import type { 測評清單 } from './evaluationManifest'
import { 當前算法版本 } from './sentenceAlgorithmVersion'
import type { 句準結果 } from './sentenceEngine'
import type { 整句測評結果介面 } from './sentenceEvaluationService'

const 庫名 = 'yuhao-assess-sentence-cache'
const 庫版本 = 1
const 倉名 = 'results'
/** 引擎口徑（束寬、證據截斷折減、候選外、提前上屏、delta 重排等）一變就作廢舊緩存 */
const 算法版本 = 當前算法版本
const 最多保留 = 6

export interface 測評緩存參數 {
  碼表指紋: string
  語料哈希: string
  領域哈希: string
  方案標識符: string
  選重鍵表: unknown
  當量表命中: boolean
  delta主排序?: boolean
  詞碼模式?: boolean
  帶上下文?: boolean
  提前狀態機?: boolean
  分片哈希?: string
}

export interface 測評緩存記録 {
  版本: 1
  鍵: string
  時間戳: number
  結果: 整句測評結果介面
  句準: 句準結果
  清單: 測評清單
}

/** FNV-1a 32 位：key 只要穩定、够散，不需要密碼學強度 */
function 哈希文本(文本: string): string {
  let 值 = 0x811c9dc5
  for (let i = 0; i < 文本.length; i++) {
    值 ^= 文本.charCodeAt(i)
    值 = Math.imul(值, 0x01000193)
  }
  return (值 >>> 0).toString(16).padStart(8, '0')
}

export function 生成測評緩存鍵(參數: 測評緩存參數): string {
  const 内容 = JSON.stringify([
    算法版本,
    參數.碼表指紋,
    參數.語料哈希,
    參數.領域哈希,
    參數.方案標識符,
    參數.選重鍵表,
    參數.當量表命中,
    Boolean(參數.delta主排序),
    Boolean(參數.詞碼模式),
    Boolean(參數.帶上下文),
    Boolean(參數.提前狀態機),
    參數.分片哈希 ?? '',
  ])
  return `${算法版本}-${哈希文本(内容)}`
}

function 打開庫(): Promise<IDBDatabase | null> {
  return new Promise(解決 => {
    if (typeof indexedDB === 'undefined') {
      解決(null)
      return
    }
    try {
      const 請求 = indexedDB.open(庫名, 庫版本)
      請求.onupgradeneeded = () => {
        const 庫 = 請求.result
        if (!庫.objectStoreNames.contains(倉名)) 庫.createObjectStore(倉名)
      }
      請求.onsuccess = () => {
        const 庫 = 請求.result
        if (庫.objectStoreNames.contains(倉名)) {
          解決(庫)
          return
        }
        庫.close()
        解決(null)
      }
      請求.onerror = () => 解決(null)
      請求.onblocked = () => 解決(null)
    } catch {
      解決(null)
    }
  })
}

async function 執行<T>(
  模式: IDBTransactionMode,
  操作: (倉: IDBObjectStore) => IDBRequest,
  默認值: T
): Promise<T> {
  const 庫 = await 打開庫()
  if (!庫) return 默認值
  return new Promise<T>(解決 => {
    try {
      const 交易 = 庫.transaction(倉名, 模式)
      const 請求 = 操作(交易.objectStore(倉名))
      請求.onsuccess = () => 解決((請求.result as T) ?? 默認值)
      請求.onerror = () => 解決(默認值)
      交易.oncomplete = () => 庫.close()
      交易.onabort = () => 解決(默認值)
    } catch {
      庫.close()
      解決(默認值)
    }
  })
}

export async function 讀取測評緩存(鍵: string): Promise<測評緩存記録 | null> {
  const 記録 = await 執行<測評緩存記録 | undefined>('readonly', 倉 => 倉.get(鍵), undefined)
  if (!記録 || 記録.版本 !== 1 || 記録.鍵 !== 鍵) return null
  if (!記録.句準 || !記録.結果 || !記録.清單) return null
  // 舊緩存没有選重分佈／手指分佈／delta 對比，鍵碰巧命中也不能用
  if (!記録.結果.全碼?.選重分佈 || !記録.結果.簡碼?.選重分佈) return null
  if (!記録.結果.全碼?.手指分佈 || !記録.結果.簡碼?.手指分佈) return null
  if (typeof 記録.句準.delta表命中 !== 'boolean') return null
  // 舊緩存没有搜索誤差／束寬參數，鍵碰巧命中也不能用
  if (!('搜索誤差' in 記録.句準)) return null
  // 舊緩存没有嚴格句準率（缺字句計入分母）與缺字原因，不能沿用
  if (typeof 記録.句準.嚴格句準率 !== 'number' || !Array.isArray(記録.句準.缺字原因)) return null
  // 舊緩存没有嚴格字準率（缺字句按全句皆錯計入字準率分母），不能沿用
  if (typeof 記録.句準.嚴格字準率 !== 'number') return null
  // 舊緩存没有分片對照與逐鍵狀態機欄位，不能沿用
  if (!Array.isArray(記録.句準.分片對照) || !('提前上屏狀態機' in 記録.句準)) return null
  if (!('束寬' in (記録.清單.參數 ?? {}))) return null
  return 記録
}

export async function 保存測評緩存(記録: Omit<測評緩存記録, '版本'>): Promise<boolean> {
  const 完整: 測評緩存記録 = { ...記録, 版本: 1 }
  const 成功 = await 執行<boolean>('readwrite', 倉 => 倉.put(完整, 完整.鍵), false)
  if (成功 !== false) await 清理舊緩存()
  return 成功 !== false
}

/** 只留最近幾輪；逐句明細不小，不能無限堆 */
export async function 清理舊緩存(): Promise<void> {
  const 全部 = await 執行<測評緩存記録[]>('readonly', 倉 => 倉.getAll(), [])
  if (全部.length <= 最多保留) return
  const 過期 = 全部
    .sort((甲, 乙) => 乙.時間戳 - 甲.時間戳)
    .slice(最多保留)
    .map(項 => 項.鍵)
  for (const 鍵 of 過期) {
    await 執行<undefined>('readwrite', 倉 => 倉.delete(鍵), undefined)
  }
}

export async function 清除測評緩存(): Promise<void> {
  await 執行<undefined>('readwrite', 倉 => 倉.clear(), undefined)
}
