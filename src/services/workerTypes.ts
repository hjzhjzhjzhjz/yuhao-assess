/** 主線程 ↔ Worker 的消息協議。兩邊都只靠這一份類型，避免各寫一套對不上。 */

import type { 編碼預覽項 } from '@/atoms/codeTable'
import type { 解析統計 } from '@/services/codeTableService'
import type { 分析計算結果, 重算進度 } from '@/services/inPlaceRecomputeService'
import type { 句準結果 } from '@/services/sentenceEngine'
import type { 處理後的碼表結果介面 } from '@/types'
import type { 選重鍵表型别 } from '@/types/scheme'

export type 碼表分隔符 = '空格' | '製表符' | '逗號' | '分號'
export type 列序 = '字符' | '編碼'

export interface 解析請求 {
  類型: 'parse'
  文本: string
  分隔符: 碼表分隔符
  第一列類型: 列序
  最大碼長: number
  編碼終止指示符列表: string[]
}

export interface 解析回傳 {
  處理結果: 處理後的碼表結果介面
  統計: 解析統計
  分隔符: 碼表分隔符
  第一列類型: 列序
  附註: string
  哈希值: string
  編碼預覽: 編碼預覽項[]
}

export interface 重算請求 {
  類型: 'recompute'
  碼表: 處理後的碼表結果介面
  選重鍵表: 選重鍵表型别
  最大碼長: number
}

export interface 整句請求 {
  類型: 'sentence'
  /** 碼表只在第一次（或 worker 重啓後）隨請求送過去，worker 按 id 緩存 */
  會話: number
  碼表?: 處理後的碼表結果介面
  句子列: string[]
  領域?: string[]
  當量表?: Record<string, number>
  保留逐句: boolean
  /** 是否把 delta top5 重排套用到主排序（默認只統計對比） */
  delta主排序?: boolean
  /** 鍵流模式：true 用 Hime 最長匹配詞碼，false 用逐字全碼 */
  詞碼模式?: boolean
  /** 是否跑逐鍵狀態機提前上屏（Hime auto_commit.rs，需逐代重解碼） */
  提前狀態機?: boolean
  /** 逐鍵狀態機抽樣句數 */
  提前狀態機上限?: number
  /** 與 句子列 等長的上文（nova-eval context 列） */
  上文?: string[]
  /** 與 句子列 等長的 split 分片標籤 */
  分片?: string[]
}

export interface 中止請求 {
  類型: 'abort'
}

export type Worker請求 = 解析請求 | 重算請求 | 整句請求 | 中止請求

export interface 進度消息 {
  類型: 'progress'
  id: number
  /** recompute 用五類分析的進度；sentence 用 0–100 的百分 */
  完成: number
  總: number
  名稱: string
}

export interface 完成消息 {
  類型: 'done'
  id: number
  結果: 解析回傳 | 分析計算結果 | 整句回傳
}

export interface 錯誤消息 {
  類型: 'error'
  id: number
  訊息: string
}

export type Worker回應 = 進度消息 | 完成消息 | 錯誤消息

export interface 整句回傳 {
  句準: 句準結果
  /** 4-gram delta 表是否成功載入，供 manifest 記録口徑 */
  delta表命中: boolean
}

export type 進度回調 = (進度: 重算進度 | { 完成項: number; 總項: number; 當前名稱: string }) => void
