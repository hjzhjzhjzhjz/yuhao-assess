/**
 * 方案配置服務
 * 提供方案的加載、導出、驗證等功能
 */

import { 生成本地標識符 } from '../atoms/localSchemes'
import type { 方案列表項介面, 方案配置介面 } from '../types/scheme'
import { 默認選重鍵表 } from '../types/scheme'
import { 公開路徑 } from '../utils/publicPath'

/**
 * 給可選字段補默認值
 *
 * 舊版方案 JSON 裏没有這些字段，補上默認值以保持向後兼容。
 * 注意：選重鍵表默認 `{ '2': ';', '3': "'" }`，
 * 而更早期的存檔是按數字鍵口徑算出來的，數值不可直接比較，
 * 需用 `bun run recompute` 重算後回寫。
 */
function 補全方案默認值(配置: 方案配置介面): 方案配置介面 {
  配置.方案參數.選重鍵表 = 配置.方案參數.選重鍵表 ?? { ...默認選重鍵表 }
  配置.方案參數.選重編碼化 = 配置.方案參數.選重編碼化 ?? false
  配置.方案參數.出簡不出全 = 配置.方案參數.出簡不出全 ?? false
  return 配置
}

/**
 * 從 public/schemes/ 加載方案配置
 */
export async function 加載方案(方案鍵名: string): Promise<方案配置介面> {
  try {
    const response = await fetch(公開路徑(`/schemes/${方案鍵名}.json`))

    if (!response.ok) {
      throw new Error(`加載方案失敗: ${response.status} ${response.statusText}`)
    }

    // 部署用的 SPA 回退（見 public/_redirects）會把任何不存在的路徑回成 index.html，
    // 狀態碼還是 200，於是 response.json() 只能抛出看不懂的 "Unexpected token '<'"。
    // 這裏按 content-type 攔一道，把它翻譯成人話。
    const 内容類型 = response.headers.get('content-type') ?? ''
    if (!内容類型.includes('json')) {
      throw new Error('方案文件不存在')
    }

    const 配置: 方案配置介面 = await response.json()

    // 驗證基本結構
    驗證方案(配置)

    return 補全方案默認值(配置)
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`加載方案「${方案鍵名}」失敗: ${error.message}`, { cause: error })
    }
    throw new Error(`加載方案「${方案鍵名}」失敗`, { cause: error })
  }
}

/**
 * 方案索引文件（public/settings/schemes-index.json）的一項。
 * 由 scripts/生成方案索引.mjs 從完整方案 JSON 抽取骨架，不含 測評結果。
 */
export interface 方案索引項介面 {
  key: string
  元數據: 方案配置介面['元數據']
  方案參數: 方案配置介面['方案參數']
  碼表元數據?: 方案配置介面['碼表元數據']
}

/**
 * 加載方案列表（輕量索引）
 *
 * 首頁卡片只需要元數據，所以默認只抓 schemes-index.json（約 2.6 KB gzip），
 * 不再把 17 份完整方案（含預先算好的測評結果，合計約 300 KB gzip）全拉下來。
 * 完整方案在選中 / 對比時再由 加載方案(鍵名) 按需獲取。
 *
 * 索引缺失或解析失敗時回退到舊路徑（逐份加載完整方案），保證功能不受影響。
 */
export async function 加載方案索引(): Promise<方案列表項介面[]> {
  try {
    const response = await fetch(公開路徑('/settings/schemes-index.json'))
    const 内容類型 = response.headers.get('content-type') ?? ''
    if (!response.ok || !内容類型.includes('json')) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`)
    }
    const data: { schemes?: 方案索引項介面[] } = await response.json()
    const 列表: 方案列表項介面[] = []
    for (const 項 of data.schemes ?? []) {
      try {
        const 配置 = 補全方案默認值({
          元數據: 項.元數據,
          方案參數: 項.方案參數,
          ...(項.碼表元數據 ? { 碼表元數據: 項.碼表元數據 } : {}),
        })
        驗證方案(配置)
        列表.push({ 鍵名: 項.key, 配置 })
      } catch (錯誤) {
        console.error(`❌ [schemeService] 索引項 ${項.key} 無效:`, 錯誤)
      }
    }
    if (列表.length > 0) return 列表
    throw new Error('方案索引爲空')
  } catch (索引錯誤) {
    console.warn('⚠️ [schemeService] 方案索引不可用，回退爲逐份加載完整方案:', 索引錯誤)
    const 方案鍵名列表 = await 列出可用方案()
    const 加載的方案列表 = await Promise.all(
      方案鍵名列表.map(鍵名 =>
        加載方案(鍵名)
          .then(配置 => ({ 鍵名, 配置 }))
          .catch(錯誤 => {
            console.error(`❌ [schemeService] 方案 ${鍵名} 加載失敗:`, 錯誤)
            return null
          })
      )
    )
    return 加載的方案列表.filter((項): 項 is 方案列表項介面 => 項 !== null)
  }
}

/**
 * 方案索引文件接口（腳本/測試用）
 */
export interface 方案索引文件 {
  schemes: 方案索引項介面[]
}

/**
 * 在方案列表裏反查當前方案的鍵名
 *
 * 用 標識符 比對只是爲了在列表裏認出是哪一份存檔（標識符各方案間不重複），
 * 返回的鍵名纔是文件名。用户自己導入的方案不在列表裏，返回 undefined，
 * 選單顯示爲空即可。
 */
export function 查找方案鍵名(
  方案列表: 方案列表項介面[],
  當前方案: 方案配置介面 | null | undefined
): string | undefined {
  if (!當前方案) return undefined
  return 方案列表.find(項 => 項.配置.元數據.標識符 === 當前方案.元數據.標識符)?.鍵名
}

/**
 * 内置方案配置接口
 */
export interface 内置方案配置 {
  key: string
  name: string
  description: string
}

/**
 * 列出所有可用的預設方案
 */
export async function 列出可用方案(): Promise<string[]> {
  try {
    console.log('🔵 [schemeService] 開始讀取 builtin-schemes.json')
    const response = await fetch(公開路徑('/settings/builtin-schemes.json'))
    if (!response.ok) {
      throw new Error('無法加載内置方案列表')
    }
    const data = await response.json()
    console.log('🔵 [schemeService] 讀取到的原始數據:', data)
    console.log('🔵 [schemeService] schemes 數組:', data.schemes)
    const keys = data.schemes.map((scheme: 内置方案配置) => scheme.key)
    console.log('🔵 [schemeService] 提取的方案鍵名列表:', keys)
    return keys
  } catch (error) {
    console.error('❌ [schemeService] 加載内置方案列表失敗:', error)
    // 返回空數組而不是抛出錯誤，讓應用能繼續運行
    return []
  }
}

/**
 * 獲取所有内置方案的詳細信息
 */
export async function 獲取内置方案列表(): Promise<内置方案配置[]> {
  try {
    console.log('🔵 [schemeService] 獲取内置方案列表 - 開始讀取')
    const response = await fetch(公開路徑('/settings/builtin-schemes.json'))
    if (!response.ok) {
      throw new Error('無法加載内置方案列表')
    }
    const data = await response.json()
    console.log('🔵 [schemeService] 獲取内置方案列表 - 讀取到:', data.schemes)
    console.log('🔵 [schemeService] 方案數量:', data.schemes.length)
    data.schemes.forEach((scheme: 内置方案配置, index: number) => {
      console.log(`  ${index + 1}. ${scheme.name} (${scheme.key}) - ${scheme.description}`)
    })
    return data.schemes
  } catch (error) {
    console.error('❌ [schemeService] 加載内置方案列表失敗:', error)
    return []
  }
}

/**
 * 驗證方案配置的完整性
 */
export function 驗證方案(配置: 方案配置介面): void {
  // 驗證元數據
  if (!配置.元數據) {
    throw new Error('缺少「元數據」字段')
  }

  if (!配置.元數據.方案名) {
    throw new Error('缺少「元數據.方案名」字段')
  }

  if (!配置.元數據.標識符) {
    throw new Error('缺少「元數據.標識符」字段')
  }

  if (!配置.元數據.版本) {
    throw new Error('缺少「元數據.版本」字段')
  }

  if (!配置.元數據.創建時間) {
    throw new Error('缺少「元數據.創建時間」字段')
  }

  if (!配置.元數據.更新時間) {
    throw new Error('缺少「元數據.更新時間」字段')
  }

  // 驗證方案參數
  if (!配置.方案參數) {
    throw new Error('缺少「方案參數」字段')
  }

  // 編碼終止指示符列表是可選的，無需驗證

  if (typeof 配置.方案參數.最大碼長 !== 'number' || 配置.方案參數.最大碼長 <= 0) {
    throw new Error('「方案參數.最大碼長」必須是正整數')
  }

  // 驗證碼表元數據（如果存在）
  //
  // ⚠️ 只校驗**寫了的**字段。這兩格本來就是可選的（讀碼表那一側一直寫作
  // `分隔符 ?? '空格'`），可這裏從前見到 碼表元數據 存在就要求分隔符合法，
  // 於是一份只有哈希值與總字符數的半成品元數據會讓整個方案抛錯；而頂欄
  // 加載方案列表時是 catch 了就丢掉的，結果就是那個方案在下拉選單裏
  // **一聲不響地不見了**。2026-10-06 魔靈與瀟明就是這麽消失的。
  if (配置.碼表元數據) {
    const 允許的分隔符 = ['空格', '製表符', '逗號', '分號']
    if (配置.碼表元數據.分隔符 !== undefined && !允許的分隔符.includes(配置.碼表元數據.分隔符)) {
      throw new Error('「碼表元數據.分隔符」必須是「空格」、「製表符」、「逗號」或「分號」')
    }

    const 允許的第一列類型 = ['字符', '編碼']
    if (
      配置.碼表元數據.第一列類型 !== undefined &&
      !允許的第一列類型.includes(配置.碼表元數據.第一列類型)
    ) {
      throw new Error('「碼表元數據.第一列類型」必須是「字符」或「編碼」')
    }
  }
}

/**
 * 導出方案配置爲 JSON 字符串
 */
export function 導出JSON(配置: 方案配置介面, 格式化 = true): string {
  return JSON.stringify(配置, null, 格式化 ? 2 : 0)
}

/**
 * 從 JSON 字符串導入方案配置
 */
export function 從JSON導入(json文本: string): 方案配置介面 {
  try {
    const 配置: 方案配置介面 = JSON.parse(json文本)
    驗證方案(配置)
    return 補全方案默認值(配置)
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error('JSON 格式錯誤: ' + error.message, { cause: error })
    }
    throw error
  }
}

/**
 * 創建空白方案配置模板
 */
export function 創建空白方案(): 方案配置介面 {
  const 當前時間 = new Date().toISOString()

  return {
    元數據: {
      方案名: '宇宙無敵超強輸入法的草稿',
      作者: '無敵超強方案設計師',
      標識符: 生成本地標識符(),
      版本: 'v0.0.1',
      創建時間: 當前時間,
      更新時間: 當前時間,
    },
    方案參數: {
      最大碼長: 4,
      選重鍵表: { ...默認選重鍵表 },
      選重編碼化: false,
      出簡不出全: false,
    },
  }
}

/**
 * 更新方案的時間戳
 */
export function 更新方案時間戳(配置: 方案配置介面): 方案配置介面 {
  return {
    ...配置,
    元數據: {
      ...配置.元數據,
      更新時間: new Date().toISOString(),
    },
  }
}

/**
 * 檢查方案是否有測評結果
 */
export function 有測評結果(配置: 方案配置介面): boolean {
  return !!配置.測評結果 && Object.keys(配置.測評結果).length > 0
}

/**
 * 獲取方案的測評完成度（百分比）
 */
export function 獲取完成度(配置: 方案配置介面): number {
  if (!配置.測評結果) return 0

  const 總指標數 = 7 // 總共 7 個測評指標
  let 已完成數 = 0

  // 動態選重包含在重碼分析中
  // 碼長分布（暫時保留，未來實現）
  if (配置.測評結果.速度當量分析) 已完成數++
  if (配置.測評結果.簡碼效率分析) 已完成數++
  if (配置.測評結果.鍵位熱力) 已完成數++

  return Math.round((已完成數 / 總指標數) * 100)
}
