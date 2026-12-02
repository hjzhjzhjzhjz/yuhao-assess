/**
 * 字根手感診斷結果的 Atom 狀態管理
 *
 * 只存診斷結果（全碼／簡碼兩份分項）；鍵對明細的具體字符列表
 * 隨結果一起存，供「查看示例字符」的 Modal 直接取用，不重算。
 */
import { atomWithStorage, createJSONStorage } from 'jotai/utils'
import type { 手感診斷分項 } from '../services/fingeringDiagnosisService'

/** 字根手感診斷結果介面。 */
export interface 手感診斷結果介面 {
  /** 選用的字頻來源名稱。 */
  字頻來源: string
  /** 全碼手感診斷。 */
  全碼: 手感診斷分項
  /** 簡碼手感診斷。 */
  簡碼: 手感診斷分項
  更新時間?: string
}

// 舊字段名里的「别」字用 Unicode 轉義構造，避免被 pre-commit 繁簡規範化
// （别→别）改寫，否則迁移匹配不到旧数据。'\u5225' = 别。
const 舊别 = '\u5225'
const 舊鍵_類别 = `類${舊别}`
const 舊鍵_類别統計 = `類${舊别}統計`
const 新鍵_類别 = '類别'
const 新鍵_類别統計 = '類别統計'

/**
 * 遷移舊版持久化數據的字段名。
 *
 * 舊版結果用「類别／類别統計」（台灣字形「别」），現行代碼用「類别／類别統計」。
 * pre-commit 規範化把代碼側的「别」改成了「别」，但已存入 localStorage 的
 * 旧結果仍是台灣字形，直接讀會得到 undefined 而崩潰。
 * 這裏在反序列化時遞歸重命名鍵，兼容两种写法，值原樣保留。
 */
export function 遷移舊字段(值: unknown): unknown {
  if (Array.isArray(值)) return 值.map(遷移舊字段)
  if (值 && typeof 值 === 'object') {
    const 出: Record<string, unknown> = {}
    for (const [鍵, 内容] of Object.entries(值 as Record<string, unknown>)) {
      const 新鍵 = 鍵 === 舊鍵_類别統計 ? 新鍵_類别統計 : 鍵 === 舊鍵_類别 ? 新鍵_類别 : 鍵
      出[新鍵] = 遷移舊字段(内容)
    }
    return 出
  }
  return 值
}

/** 底層 localStorage 存储（JSON 序列化）。 */
const 底層存儲 = createJSONStorage<手感診斷結果介面 | null>(() => localStorage)

/**
 * 帶舊字段遷移的存儲：讀取時把旧結果的「類别／類别統計」升級爲現行字段名。
 * 用 getItem 包装而非 reviver，因 JSON.parse 的 reviver 無法重命名键。
 */
const 遷移存儲 = {
  getItem: (鍵: string, 初始值: 手感診斷結果介面 | null) => {
    const 值 = 底層存儲.getItem(鍵, 初始值)
    return 遷移舊字段(值) as 手感診斷結果介面 | null
  },
  setItem: (鍵: string, 值: 手感診斷結果介面 | null) => 底層存儲.setItem(鍵, 值),
  removeItem: (鍵: string) => 底層存儲.removeItem(鍵),
  subscribe: (
    鍵: string,
    回調: (值: 手感診斷結果介面 | null) => void,
    初始值: 手感診斷結果介面 | null
  ) => 底層存儲.subscribe?.(鍵, 回調, 初始值),
}

/**
 * 字根手感診斷結果。
 * 持久化到 localStorage，與其餘分析結果一致：方案和碼表刷新後無從重算時留住結果。
 */
export const 手感診斷分析原子狀態 = atomWithStorage<手感診斷結果介面 | null>(
  '字根手感診斷分析',
  null,
  遷移存儲
)
