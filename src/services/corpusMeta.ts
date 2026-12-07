/**
 * 語料元數據：來源可追溯性
 *
 * 「這輪 100% 是哪一批句子算出來的」以前只能靠用户自己記。公開評測集
 * （nova-eval 等）動輒幾千句、還會更新版本，光報句數不够——同一句數的兩份
 * 語料可能完全不同。這裏給出：句數 / 字數 / 平均句長 / 重複句 / 領域數 / 哈希。
 *
 * 哈希按**句子序列**算（不是原始文件字節）：内置語料與上傳語料走同一條路徑，
 * 换行符、BOM、編碼差異都不影響，句子内容或順序變了才會變。
 */

/** FNV-1a 32 位：够短够散，頁面上顯示 8 位十六進制即可區分兩份語料 */
function 哈希(文本: string): string {
  let 值 = 0x811c9dc5
  for (let i = 0; i < 文本.length; i++) {
    值 ^= 文本.charCodeAt(i)
    值 = Math.imul(值, 0x01000193)
  }
  return (值 >>> 0).toString(16).padStart(8, '0')
}

/** 領域標籤序列也用同一哈希：結果緩存要同時鎖定句子與標籤 */
export function 文本哈希(文本: string): string {
  return 哈希(文本)
}

export interface 語料元數據 {
  句數: number
  字數: number
  平均句長: number
  /** 去重後的句數 */
  唯一句數: number
  /** 重複出現的句數（唯一句數以外的那些）；nova-eval 自己也留着重複句 */
  重複句數: number
  /** 有幾個不同的領域標籤；没有標籤時爲 0 */
  領域數: number
  /** 句子序列的 FNV-1a 32 位哈希 */
  哈希: string
}

export function 計算語料元數據(句子: string[], 領域?: string[] | null): 語料元數據 {
  let 字數 = 0
  const 唯一 = new Set<string>()
  for (const 句 of 句子) {
    字數 += [...句].length
    唯一.add(句)
  }
  const 領域集合 = new Set((領域 ?? []).filter(名 => 名))
  return {
    句數: 句子.length,
    字數,
    平均句長: 句子.length > 0 ? 字數 / 句子.length : 0,
    唯一句數: 唯一.size,
    重複句數: 句子.length - 唯一.size,
    領域數: 領域集合.size,
    哈希: 哈希(句子.join('\n')),
  }
}

/** 一行摘要，給上傳區與結果卡腳註用 */
export function 語料元數據摘要(元數據: 語料元數據): string {
  const 段: string[] = [
    `${元數據.句數.toLocaleString()} 句`,
    `${元數據.字數.toLocaleString()} 字`,
    `均 ${元數據.平均句長.toFixed(1)} 字/句`,
  ]
  if (元數據.領域數 > 0) 段.push(`${元數據.領域數} 個領域`)
  if (元數據.重複句數 > 0) 段.push(`重複 ${元數據.重複句數.toLocaleString()} 句`)
  段.push(`#${元數據.哈希}`)
  return 段.join(' · ')
}
