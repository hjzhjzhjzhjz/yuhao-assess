/**
 * 恢復上次會話用過的碼表
 *
 * 進站（MainLayout 掛載）時調一次：讀本機存檔 → 按當前方案參數重新解析 → 填回原子。
 * 放在背景跑，不擋頁面渲染；解析期間用 `碼表加載中原子狀態` 表示「正在恢復」。
 *
 * 兩個必須守住的競態：
 *   ① 用户在這幾秒裏自己上傳了碼表——解析是異步的，寫回前要再檢查一次，不能覆蓋。
 *   ② 碼表屬於某個方案，方案換了就不能拿舊碼表按新格式解析——標識符對不上直接放棄。
 */

import type { Store } from 'jotai/vanilla'
import {
  碼表元數據原子狀態,
  碼表加載中原子狀態,
  碼表原子狀態,
  碼表恢復信息原子狀態,
  編碼預覽數據原子狀態,
} from '@/atoms/codeTable'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 生成編碼預覽 } from './codeTableService'
import { 清除碼表, 讀取碼表 } from './codeTableStore'
import { worker可用, 請求Worker } from './workerClient'
import type { 解析回傳 } from './workerTypes'

export interface 恢復結果 {
  狀態: 'restored' | 'none' | 'mismatch' | 'failed'
  字符數?: number
  信息?: string
}

/**
 * 嘗試恢復上次的碼表。
 * @param store 呼叫方組件的 Jotai store（由 useStore() 取得）
 */
export async function 恢復上次碼表(store: Store): Promise<恢復結果> {
  // 已經有碼表了（手動上傳在先，或别的入口恢復過）就不動
  if (store.get(碼表原子狀態)) return { 狀態: 'none' }

  const 記録 = await 讀取碼表()
  if (!記録) return { 狀態: 'none' }

  const 方案 = store.get(當前方案原子狀態)
  if (!方案) return { 狀態: 'none' }
  // 碼表是綁在方案上的：換了方案就不套用，免得按錯的格式解析出半截
  if (記録.方案標識符 && 方案.元數據?.標識符 !== 記録.方案標識符) {
    return { 狀態: 'mismatch', 信息: '上次的碼表屬於别的方案' }
  }

  store.set(碼表加載中原子狀態, true)
  try {
    // 優先用記録裏存的解析參數：方案可能剛被清掉或改了，存的參數才是當時的真實口徑
    const 參數 = 記録.參數 ?? {
      分隔符: 方案.碼表元數據?.分隔符 ?? '製表符',
      第一列類型: 方案.碼表元數據?.第一列類型 ?? '字符',
      最大碼長: 方案.方案參數.最大碼長,
      編碼終止指示符列表: 方案.方案參數.編碼終止指示符列表,
    }
    // 與手動上傳走同一條 worker 解析路徑（含列序/分隔符自動糾正），
    // 避免進站恢復時又在後台把主線程卡住幾秒。
    if (!worker可用()) throw new Error('分析 Worker 不可用')
    const 解析結果 = await 請求Worker<解析回傳>({
      類型: 'parse',
      文本: 記録.文本,
      分隔符: 參數.分隔符,
      第一列類型: 參數.第一列類型,
      最大碼長: 參數.最大碼長,
      編碼終止指示符列表: 參數.編碼終止指示符列表 ?? [],
    })
    const 處理結果 = 解析結果.處理結果

    if (store.get(碼表原子狀態)) return { 狀態: 'none' }

    store.set(碼表原子狀態, 處理結果)
    store.set(編碼預覽數據原子狀態, 生成編碼預覽(處理結果))
    store.set(碼表元數據原子狀態, { uploadTime: 記録.時間戳 })
    store.set(碼表恢復信息原子狀態, {
      檔名: 記録.檔名,
      來源: 記録.來源,
      字符數: 處理結果.全碼表.size,
      時間戳: 記録.時間戳,
    })

    return { 狀態: 'restored', 字符數: 處理結果.全碼表.size }
  } catch (錯誤) {
    return { 狀態: 'failed', 信息: 錯誤 instanceof Error ? 錯誤.message : '恢復上次碼表失敗' }
  } finally {
    store.set(碼表加載中原子狀態, false)
  }
}
