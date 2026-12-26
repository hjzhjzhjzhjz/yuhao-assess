/**
 * 測評清單（manifest）：讓一輪數字可以事後復現
 *
 * 頁面上的句準率若只留一個百分比，换了碼表／語料／模型就再也對不上。
 * 這裏仿照外部基準的 manifest，把方案標識、碼表 SHA-256、語料哈希、模型 SHA-256、
 * 固定 seed 與全部測評參數寫進一份 JSON，隨首選結果一起導出。
 *
 * seed 説明：本頁永遠跑完整語料、不做隨機抽樣，也没有個人學習或隨機 beam 抖動。
 * 仍保留種子欄位（固定 0）以跟外部口徑對齊，並明確標記「確定性執行」。
 */

import type { 處理後的碼表結果介面 } from '@/types'
import type { 選重鍵表型别 } from '@/types/scheme'
import { 公開路徑 } from '@/utils/publicPath'
import type { 語料元數據 } from './corpusMeta'
import type { 句準結果, 束寬配置 } from './sentenceEngine'
import { 内置模型文件, 寬束, 默認束寬 } from './sentenceEngine'

const 模型路徑 = 内置模型文件

export interface 測評清單 {
  格式版本: 1
  生成時間: string
  測評標識: string
  /** 固定 0：全量測評，無抽樣 */
  隨機種子: number
  隨機種子説明: string
  確定性執行: boolean
  方案: {
    名稱: string
    標識符: string
    選重鍵表: 選重鍵表型别
  }
  碼表: {
    /** 原始碼表文本的 SHA-256；方案元數據没有時按目前的映射即時計算 */
    SHA256: string
    哈希來源: '方案元數據' | '即時計算'
    字符數: number
    全碼條目: number
    詞語條目: number
  }
  語料: {
    來源: string
    檔名: string
    句數: number
    字數: number
    領域數: number
    /** 句子序列的 FNV-1a 32 位哈希 */
    哈希: string
  }
  模型: {
    名稱: string
    路徑: string
    SHA256: string | null
  }
  參數: {
    測評範圍: string
    提前上屏上限: number
    提前上屏門檻: number
    候選上限: number
    當量表命中: boolean
    /** 4-gram delta 表是否載入（缺失時重排對比爲 null） */
    delta表命中: boolean
    /** 是否把 delta top5 重排套用到主排序 */
    delta主排序: boolean
    delta重排候選數: number | null
    /** 主解碼束寬配置（位置→路徑上限、末桶池寬） */
    束寬: 束寬配置
    /** 搜索誤差復算用的寬束配置 */
    寬束: 束寬配置
    搜索誤差復算: boolean
    /** 鍵流模式：逐字全碼 / Hime 最長匹配詞碼 */
    鍵流模式: '逐字全碼' | '最長匹配詞碼'
    /** 是否帶 nova-eval context 列作左上下文 */
    帶上下文: boolean
    /** 是否跑逐鍵狀態機提前上屏 */
    提前狀態機: boolean
  }
  結果摘要: {
    解碼句數: number
    句準率: number
    嚴格句準率: number
    字準率: number
    嚴格字準率: number
    提前覆蓋率: number | null
    狀態機覆蓋率: number | null
    正確前綴覆蓋率: number | null
    錯提前句數: number | null
    錯提前事件: number | null
    搜索誤差救回句數: number | null
    搜索誤差救回率: number | null
    搜索誤差寬束句準率: number | null
    已中止: boolean
  }
}

export interface 建立清單輸入 {
  碼表: 處理後的碼表結果介面
  方案: {
    方案名?: string
    標識符?: string
    碼表哈希值?: string
    總字符數?: number
  } | null
  語料來源: string
  語料檔名: string
  語料元數據: 語料元數據 | null
  選重鍵表: 選重鍵表型别
  提前上屏上限: number
  提前上屏門檻: number
  當量表命中: boolean
  delta表命中: boolean
  /** 是否把 delta top5 重排套用到主排序 */
  delta主排序: boolean
  詞碼模式?: boolean
  帶上下文?: boolean
  提前狀態機?: boolean
  句準: 句準結果
}

let 模型哈希請求: Promise<string | null> | null = null

async function 哈希位元組(數據: ArrayBuffer | Uint8Array): Promise<string> {
  const 來源 = 數據 instanceof Uint8Array ? 數據 : new Uint8Array(數據)
  const 摘要 = await crypto.subtle.digest('SHA-256', 來源 as unknown as BufferSource)
  return Array.from(new Uint8Array(摘要), 位元組 => 位元組.toString(16).padStart(2, '0')).join('')
}

async function 哈希文本(文本: string): Promise<string> {
  return 哈希位元組(new TextEncoder().encode(文本))
}

/** 模型哈希只算一次：1.4MB 文件没必要每輪重拉 */
function 取模型哈希(): Promise<string | null> {
  if (!模型哈希請求) {
    模型哈希請求 = (async () => {
      try {
        const 響應 = await fetch(公開路徑(模型路徑))
        if (!響應.ok) return null
        return await 哈希位元組(await 響應.arrayBuffer())
      } catch {
        return null
      }
    })()
  }
  return 模型哈希請求
}

/** 方案元數據没帶哈希時，按映射内容算一份確定性的 SHA-256 */
async function 即時計算碼表哈希(碼表: 處理後的碼表結果介面): Promise<string> {
  const 排序 = (甲: string, 乙: string) => (甲 < 乙 ? -1 : 甲 > 乙 ? 1 : 0)
  const 行: string[] = []
  const 單字 = [...碼表.全碼表.entries()].sort((甲, 乙) => 排序(甲[0], 乙[0]))
  for (const [字, 碼組] of 單字) 行.push(`字\t${字}\t${(碼組 ?? []).join(',')}`)
  const 詞語 = [...(碼表.詞語全碼加選重鍵表?.entries() ?? [])].sort((甲, 乙) => 排序(甲[0], 乙[0]))
  for (const [詞, 碼組] of 詞語) 行.push(`詞\t${詞}\t${(碼組 ?? []).join(',')}`)
  return 哈希文本(行.join('\n'))
}

const 碼表指紋緩存 = new WeakMap<object, Promise<string>>()

/**
 * 碼表結構指紋：結果緩存與 manifest 共用同一口徑。
 * 按對象緩存 promise，同一份碼表在進頁查緩存與测评完寫清单时只算一次。
 */
export function 計算碼表指紋(碼表: 處理後的碼表結果介面): Promise<string> {
  const 已有 = 碼表指紋緩存.get(碼表)
  if (已有) return 已有
  const 請求 = 即時計算碼表哈希(碼表)
  碼表指紋緩存.set(碼表, 請求)
  return 請求
}

function 安全標識(文本: string): string {
  return (
    文本
      .trim()
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'unknown'
  )
}

export async function 建立測評清單(輸入: 建立清單輸入): Promise<測評清單> {
  const 元數據 = 輸入.語料元數據
  const 已有哈希 = 輸入.方案?.碼表哈希值?.trim()
  const 碼表哈希 = 已有哈希 || (await 計算碼表指紋(輸入.碼表))
  const 模型哈希 = await 取模型哈希()
  const 標識符 = 輸入.方案?.標識符 || 輸入.方案?.方案名 || 'scheme'
  const 語料哈希 = 元數據?.哈希 ?? 'unknown'
  const 提前 = 輸入.句準.提前上屏

  return {
    格式版本: 1,
    生成時間: new Date().toISOString(),
    測評標識: `${安全標識(標識符)}-${語料哈希}-seed0`,
    隨機種子: 0,
    隨機種子説明: '全量測評，無隨機抽樣、無個人學習；固定 0 表示確定性執行',
    確定性執行: true,
    方案: {
      名稱: 輸入.方案?.方案名 ?? '方案',
      標識符,
      選重鍵表: 輸入.選重鍵表,
    },
    碼表: {
      SHA256: 碼表哈希,
      哈希來源: 已有哈希 ? '方案元數據' : '即時計算',
      字符數: 輸入.方案?.總字符數 ?? 輸入.碼表.全碼表.size,
      全碼條目: 輸入.碼表.全碼表.size,
      詞語條目: 輸入.碼表.詞語全碼加選重鍵表?.size ?? 0,
    },
    語料: {
      來源: 輸入.語料來源,
      檔名: 輸入.語料檔名,
      句數: 元數據?.句數 ?? 0,
      字數: 元數據?.字數 ?? 0,
      領域數: 元數據?.領域數 ?? 0,
      哈希: 語料哈希,
    },
    模型: {
      名稱: 'sentence-ngram-small.hng',
      路徑: 模型路徑,
      SHA256: 模型哈希,
    },
    參數: {
      測評範圍: '整份語料（不分檔）',
      提前上屏上限: 輸入.提前上屏上限,
      提前上屏門檻: 輸入.提前上屏門檻,
      候選上限: 20,
      當量表命中: 輸入.當量表命中,
      delta表命中: 輸入.delta表命中,
      delta主排序: 輸入.delta主排序,
      delta重排候選數: 輸入.句準.delta重排?.候選數 ?? null,
      束寬: 默認束寬,
      寬束: 寬束,
      搜索誤差復算: 輸入.句準.搜索誤差 !== null,
      鍵流模式: 輸入.詞碼模式 ? '最長匹配詞碼' : '逐字全碼',
      帶上下文: Boolean(輸入.帶上下文),
      提前狀態機: Boolean(輸入.提前狀態機),
    },
    結果摘要: {
      解碼句數: 輸入.句準.句數,
      句準率: 輸入.句準.首準率,
      嚴格句準率: 輸入.句準.嚴格句準率,
      字準率: 輸入.句準.字準率,
      嚴格字準率: 輸入.句準.嚴格字準率,
      提前覆蓋率: 提前?.覆蓋率 ?? null,
      狀態機覆蓋率: 輸入.句準.提前上屏狀態機?.覆蓋率 ?? null,
      正確前綴覆蓋率: 提前?.正確前綴覆蓋率 ?? null,
      錯提前句數: 提前?.錯提前句數 ?? null,
      錯提前事件: 提前?.錯提前事件 ?? null,
      搜索誤差救回句數: 輸入.句準.搜索誤差?.救回句數 ?? null,
      搜索誤差救回率: 輸入.句準.搜索誤差?.救回率 ?? null,
      搜索誤差寬束句準率: 輸入.句準.搜索誤差?.寬束句準率 ?? null,
      已中止: 輸入.句準.已中止,
    },
  }
}

export function 序列化測評清單(清單: 測評清單): string {
  return `${JSON.stringify(清單, null, 2)}\n`
}

/** 一行摘要，放在導出按鈕旁邊：不用展開 JSON 就能確認是哪一輪結果 */
export function 測評清單摘要(清單: 測評清單): string {
  const 短 = (值: string | null) => (值 ? `#${值.slice(0, 8)}` : '未取得')
  return [
    `碼表 ${短(清單.碼表.SHA256)}`,
    `語料 #${清單.語料.哈希}`,
    `模型 ${短(清單.模型.SHA256)}`,
    `seed ${清單.隨機種子}`,
  ].join(' · ')
}
