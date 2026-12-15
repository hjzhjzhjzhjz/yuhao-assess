import type { 動態選重分析結果介面 } from '@/atoms/dynamicDuplicate'
import type { 手感診斷結果介面 } from '@/atoms/fingeringDiagnosis'
import type { 鍵位熱力分析結果介面 } from '@/atoms/keyboardHeatmap'
import type { 簡碼效率分析結果介面 } from '@/atoms/shortCodeEfficiency'
import type { 速度當量分析結果介面 } from '@/atoms/speedEquivalent'
import type { 靜態重碼分析結果介面 } from '@/atoms/staticDuplicate'
import type { 方案配置介面 } from '@/types/scheme'
import { 取手感分項摘要 } from './fingeringDiagnosisService'
import type { 整句測評摘要介面 } from './sentenceEvaluationService'

/**
 * 分析結果集合
 */
export interface 分析結果集 {
  靜態重碼分析結果: 靜態重碼分析結果介面 | null
  動態選重分析結果: 動態選重分析結果介面 | null
  速度當量分析結果: 速度當量分析結果介面 | null
  簡碼效率分析結果: 簡碼效率分析結果介面 | null
  鍵位熱力分析結果: 鍵位熱力分析結果介面 | null
  /** 字根手感面板診斷的當前字頻來源（可選；方案對比也讀方案存檔裏的完整結果） */
  手感診斷分析結果?: 手感診斷結果介面 | null
  /** 整句測評摘要（可選；只存頭部指標，供方案對比用） */
  整句測評摘要?: 整句測評摘要介面 | null
}

/**
 * 把各 atom 裏的測評結果收成一份 `方案配置介面['測評結果']`
 *
 * 這是 `應用方案數據` 的反方向：把各 atom 的結果收成存檔格式，
 * 與導出、克隆、本地方案自動同步共用同一支。
 */
export function 收集測評結果(分析結果: 分析結果集): 方案配置介面['測評結果'] {
  const 出: 方案配置介面['測評結果'] = {
    靜態重碼分析: 分析結果.靜態重碼分析結果 ?? undefined,
    動態選重分析: 分析結果.動態選重分析結果 ?? undefined,
    速度當量分析: 分析結果.速度當量分析結果 ?? undefined,
    簡碼效率分析: 分析結果.簡碼效率分析結果 ?? undefined,
    鍵位熱力: 分析結果.鍵位熱力分析結果 ?? undefined,
  }
  const 手感 = 分析結果.手感診斷分析結果
  if (手感) {
    出.字根手感 = {
      各字頻: {
        [手感.字頻來源]: {
          全碼: 取手感分項摘要(手感.全碼),
          簡碼: 取手感分項摘要(手感.簡碼),
        },
      },
      更新時間: 手感.更新時間,
    }
  }
  if (分析結果.整句測評摘要) 出.整句測評 = 分析結果.整句測評摘要
  return 出
}

/**
 * 合併新舊兩份 `測評結果`：新的覆蓋舊的，但「字根手感」按字頻來源合併，
 * 不讓只算了單一來源的當前結果把方案存檔裏其它來源抹掉。
 */
export function 合併測評結果(
  舊: 方案配置介面['測評結果'] | undefined,
  新: 方案配置介面['測評結果'] | undefined
): 方案配置介面['測評結果'] {
  const 出 = { ...(舊 ?? {}), ...(新 ?? {}) }
  if (舊?.字根手感 || 新?.字根手感) {
    出.字根手感 = {
      ...(舊?.字根手感 ?? {}),
      ...(新?.字根手感 ?? {}),
      各字頻: {
        ...(舊?.字根手感?.各字頻 ?? {}),
        ...(新?.字根手感?.各字頻 ?? {}),
      },
      更新時間: 新?.字根手感?.更新時間 ?? 舊?.字根手感?.更新時間,
    }
  }
  return 出
}

/**
 * 導出方案配置爲JSON，自動下載
 * @param 當前方案 方案配置對象
 * @param 分析結果 包含各種分析結果的對象
 * @param 簡易文件名 是否使用簡易文件名（僅包含方案唯一識别符），默認爲false
 * @returns 返回導出結果對象，包含成功與否和提示訊息
 */
export function 導出方案配置JSON(
  當前方案: 方案配置介面,
  分析結果: 分析結果集,
  簡易文件名: boolean
): { success: boolean; message?: string } {
  try {
    // 構建導出數據
    const 導出數據: 方案配置介面 = {
      ...當前方案,
      測評結果: 合併測評結果(當前方案.測評結果, 收集測評結果(分析結果)),
    }

    // 生成JSON並下載
    const json文本 = JSON.stringify(導出數據, null, 2)
    const blob = new Blob([json文本], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url

    // 文件名格式：標識符-方案名-作者-版本號.json
    const 標識符 = 當前方案.元數據.標識符
    const 方案名 = 當前方案.元數據.方案名
    const 作者 = 當前方案.元數據.作者 || 'unknown'
    const 版本 = 當前方案.元數據.版本 || '1.0.0'
    if (簡易文件名) {
      a.download = `${標識符}.json`
    } else {
      a.download = `${標識符}-${方案名}-${作者}-${版本}.json`
    }

    a.click()
    URL.revokeObjectURL(url)

    // 生成提示訊息
    const 結果列表 = [
      分析結果.靜態重碼分析結果 && '靜態重碼分析',
      分析結果.動態選重分析結果 && '動態選重分析',
      分析結果.速度當量分析結果 && '速度當量分析',
      分析結果.簡碼效率分析結果 && '簡碼效率分析',
      分析結果.鍵位熱力分析結果 && '鍵位熱力分析',
      分析結果.手感診斷分析結果 && '字根手感',
      分析結果.整句測評摘要 && '整句測評',
    ].filter(Boolean)
    const 提示 = 結果列表.length > 0 ? `（包含${結果列表.join('、')}結果）` : ''

    return {
      success: true,
      message: `方案配置已導出${提示}`,
    }
  } catch (錯誤) {
    console.error('[exportService] 導出配置失敗:', 錯誤)
    return {
      success: false,
      message: '導出配置失敗',
    }
  }
}
