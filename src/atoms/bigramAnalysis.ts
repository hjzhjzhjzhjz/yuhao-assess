/**
 * 鍵間連擊分析結果
 *
 * 不持久化：結果由碼表即時算出，方案存檔裏没有這個字段，
 * 刷新後就算把舊數字留在 localStorage 也對不上新載入的碼表。
 */
import { atom } from 'jotai'
import type { 連擊分析結果介面 } from '@/services/bigramAnalysisService'

export const 連擊分析原子狀態 = atom<連擊分析結果介面 | null>(null)
