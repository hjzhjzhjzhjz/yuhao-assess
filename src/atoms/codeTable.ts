import { atom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'
import type { 解析統計 } from '@/services/codeTableService'
import type { 處理後的碼表結果介面 } from '@/types'

// 原始碼表數據（原子狀態）
export const 原始碼表原子狀態 = atom<string>('')

// 解析後的碼表數據（原子狀態）
export const 碼表原子狀態 = atom<處理後的碼表結果介面 | null>(null)

// 碼表元數據（持久化原子狀態）
export const 碼表元數據原子狀態 = atomWithStorage('codeTableMeta', {
  uploadTime: 0,
})

// 碼表狀態（原子狀態）
export const 碼表加載中原子狀態 = atom<boolean>(false)
export const 碼表錯誤原子狀態 = atom<string | null>(null)

/** 碼表是從本機存檔恢復來的（不是本次會話手動上傳），首頁據此給一條提示 */
export interface 碼表恢復信息 {
  檔名: string
  來源: 'upload' | 'fetch'
  字符數: number
  時間戳: number
}

// 恢復信息（内存态）：手動上傳或清除時置空
export const 碼表恢復信息原子狀態 = atom<碼表恢復信息 | null>(null)

// 編碼預覽數據介面
export interface 編碼預覽項 {
  char: string
  fullCode: string
  shortCode: string
  全碼加選重鍵表: string
  簡碼加選重鍵表: string
}

// 編碼預覽數據（原子狀態）
export const 編碼預覽數據原子狀態 = atom<編碼預覽項[]>([])

// 最近一次解析的逐行統計（供碼表解析頁展示跳過原因，内存态）
export const 解析統計原子狀態 = atom<解析統計 | null>(null)
