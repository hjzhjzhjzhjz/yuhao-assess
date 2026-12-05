/**
 * 碼表文本解碼
 *
 * 用户手上的碼表來源五花八門：Linux 下是 UTF-8，Windows 記事本另存常是 GBK，
 * 還有的導出成 UTF-16。之前一律 `readAsText(file)` 按 UTF-8 讀，GBK 的漢字會變成
 * 一串替換符號（U+FFFD），解析出來 0 條，界面上只說「請檢查格式」，完全看不出是編碼問題。
 *
 * 這裏按 BOM → UTF-8 嚴格試解 → GBK 兜底 的順序判斷，並回報實際用的編碼，
 * 讓上層能把「用了 GBK 讀」寫進提示裏。
 */

export type 文本編碼 = 'utf-8' | 'utf-16le' | 'utf-16be' | 'gbk'

export interface 解碼結果 {
  文本: string
  編碼: 文本編碼
}

function 試解(緩衝: ArrayBuffer, 編碼: string): string | null {
  try {
    return new TextDecoder(編碼, { fatal: true }).decode(緩衝)
  } catch {
    return null
  }
}

/** 把 ArrayBuffer 解成文本，順帶回報判定出的編碼 */
export function 解碼文本(緩衝: ArrayBuffer): 解碼結果 {
  const 字節 = new Uint8Array(緩衝)

  if (字節.length >= 2) {
    if (字節[0] === 0xff && 字節[1] === 0xfe) {
      return { 文本: new TextDecoder('utf-16le').decode(緩衝), 編碼: 'utf-16le' }
    }
    if (字節[0] === 0xfe && 字節[1] === 0xff) {
      return { 文本: new TextDecoder('utf-16be').decode(緩衝), 編碼: 'utf-16be' }
    }
  }

  // UTF-8 BOM：TextDecoder('utf-8') 會自己吃掉，不必手動切
  const utf8 = 試解(緩衝, 'utf-8')
  if (utf8 !== null) return { 文本: utf8, 編碼: 'utf-8' }

  // 嚴格 UTF-8 解不開就是别的編碼：中文碼表裏最常見的是 GBK
  const gbk = 試解(緩衝, 'gbk')
  if (gbk !== null) return { 文本: gbk, 編碼: 'gbk' }

  // 都不行就退回宽松 UTF-8（會留替換符，但至少不抛錯）
  return { 文本: new TextDecoder('utf-8').decode(緩衝), 編碼: 'utf-8' }
}
