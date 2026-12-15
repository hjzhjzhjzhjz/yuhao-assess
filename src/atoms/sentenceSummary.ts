/**
 * 整句測評摘要的 Atom 狀態管理
 *
 * 只存方案對比頁會用到的頭部指標（不含逐句明細），跟着本地方案一起落盤。
 * 完整結果與逐句明細仍在 SentenceEvaluationPage 的本地狀態與 IndexedDB 緩存裏。
 */
import { atomWithStorage } from 'jotai/utils'
import type { 整句測評摘要介面 } from '@/services/sentenceEvaluationService'

export const 整句測評摘要原子狀態 = atomWithStorage<整句測評摘要介面 | null>('整句測評摘要', null)
