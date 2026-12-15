import { useAtomValue, useSetAtom } from 'jotai'
import { useMemo } from 'react'
import { 原始碼表原子狀態, 碼表原子狀態, 編碼預覽數據原子狀態 } from '@/atoms/codeTable'
import { 動態選重分析原子狀態 } from '@/atoms/dynamicDuplicate'
import { 手感診斷分析原子狀態 } from '@/atoms/fingeringDiagnosis'
import { 鍵位熱力分析原子狀態 } from '@/atoms/keyboardHeatmap'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 整句測評摘要原子狀態 } from '@/atoms/sentenceSummary'
import { 簡碼效率分析原子狀態 } from '@/atoms/shortCodeEfficiency'
import { 當量詳情原子狀態, 速度當量分析原子狀態 } from '@/atoms/speedEquivalent'
import { 靜態重碼分析原子狀態 } from '@/atoms/staticDuplicate'
import type { 方案應用Setters } from '@/services/atomResetService'
import type { 分析結果集 } from '@/services/exportService'

/**
 * 方案狀態讀寫集合
 *
 * 首頁（加載 / 克隆 / 清空本地方案）與頂欄（導入 / 導出）都要同一份
 * 「所有寫入方案狀態的 setter」和「五類測評結果」，收在一處，
 * 以後加一類測評結果只改這裏；兩邊各列一遍曾漏掉手感診斷。
 */
export function useSchemeState() {
  const 設置當前方案 = useSetAtom(當前方案原子狀態)
  const 設置碼表數據 = useSetAtom(碼表原子狀態)
  const 設置原始碼表 = useSetAtom(原始碼表原子狀態)
  const 設置編碼預覽數據 = useSetAtom(編碼預覽數據原子狀態)
  const 設置靜態重碼分析結果 = useSetAtom(靜態重碼分析原子狀態)
  const 設置動態選重分析結果 = useSetAtom(動態選重分析原子狀態)
  const 設置速度當量分析結果 = useSetAtom(速度當量分析原子狀態)
  const 設置當量詳情 = useSetAtom(當量詳情原子狀態)
  const 設置簡碼效率分析結果 = useSetAtom(簡碼效率分析原子狀態)
  const 設置鍵位熱力分析結果 = useSetAtom(鍵位熱力分析原子狀態)
  const 設置手感診斷分析結果 = useSetAtom(手感診斷分析原子狀態)
  const 設置整句測評摘要 = useSetAtom(整句測評摘要原子狀態)

  const 方案Setters = useMemo<方案應用Setters>(
    () => ({
      設置當前方案,
      設置碼表數據,
      設置原始碼表,
      設置編碼預覽數據,
      設置靜態重碼分析結果,
      設置動態選重分析結果,
      設置速度當量分析結果,
      設置當量詳情,
      設置簡碼效率分析結果,
      設置鍵位熱力分析結果,
      設置手感診斷分析結果,
      設置整句測評摘要,
    }),
    [
      設置當前方案,
      設置碼表數據,
      設置原始碼表,
      設置編碼預覽數據,
      設置靜態重碼分析結果,
      設置動態選重分析結果,
      設置速度當量分析結果,
      設置當量詳情,
      設置簡碼效率分析結果,
      設置鍵位熱力分析結果,
      設置手感診斷分析結果,
      設置整句測評摘要,
    ]
  )

  const 靜態重碼分析結果 = useAtomValue(靜態重碼分析原子狀態)
  const 動態選重分析結果 = useAtomValue(動態選重分析原子狀態)
  const 速度當量分析結果 = useAtomValue(速度當量分析原子狀態)
  const 簡碼效率分析結果 = useAtomValue(簡碼效率分析原子狀態)
  const 鍵位熱力分析結果 = useAtomValue(鍵位熱力分析原子狀態)
  const 手感診斷分析結果 = useAtomValue(手感診斷分析原子狀態)
  const 整句測評摘要 = useAtomValue(整句測評摘要原子狀態)

  const 當前分析結果 = useMemo<分析結果集>(
    () => ({
      靜態重碼分析結果,
      動態選重分析結果,
      速度當量分析結果,
      簡碼效率分析結果,
      鍵位熱力分析結果,
      手感診斷分析結果,
      整句測評摘要,
    }),
    [
      靜態重碼分析結果,
      動態選重分析結果,
      速度當量分析結果,
      簡碼效率分析結果,
      鍵位熱力分析結果,
      手感診斷分析結果,
      整句測評摘要,
    ]
  )

  return { 方案Setters, 當前分析結果 }
}
