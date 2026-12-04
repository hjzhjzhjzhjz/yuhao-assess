/**
 * 整句詞圖（移植自 Hime `sentence/lexicon.rs`）
 *
 * 碼表讀成「編碼 → 帶名次的邊」：名次取該編碼下的出現順序（1 起），不疊加用户詞。
 * 另外記録碼長集合、每個編碼的所有真前綴（判斷未打完的碼尾），以及 `最優單字`
 * （某個單字用了它最短的多鍵編碼）。只收純 ASCII 字母編碼。
 */

import type { 碼表型别 } from '../../types'

/** 詞圖裏的一條邊 */
export interface 詞圖邊 {
  /** 這條邊輸出的文字（一字或一詞） */
  文本: string
  /** 同名次：同一編碼下的文件序，1 起 */
  名次: number
  /** 是否爲「該字最短多鍵編碼」上的單字邊 */
  最優單字: boolean
}

const 最大邊碼長 = 8

function 是純字母碼(碼: string): boolean {
  if (!碼) return false
  for (let i = 0; i < 碼.length; i++) {
    const c = 碼.charCodeAt(i)
    const 是字母 = (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
    if (!是字母) return false
  }
  return true
}

export class 整句詞圖 {
  private 表 = new Map<string, 詞圖邊[]>()
  private 前綴 = new Set<string>()
  private 長度集合: number[] = []
  private 最大長 = 1
  private 邊總數 = 0
  private 反查 = new Map<string, string>()
  private 拼法 = new Map<string, string[]>()

  private constructor() {}

  /** 從「候選\t編碼」文本建圖（與 Hime 的整句碼表同格式） */
  static 解析(内容: string): 整句詞圖 {
    const 圖 = new 整句詞圖()
    const 最優單字碼 = new Map<string, string>()
    const 長度集 = new Set<number>()

    for (const 原始行 of 内容.split(/\r?\n/)) {
      const 行 = 原始行.trimEnd()
      if (!行 || 行.startsWith('#')) continue
      const 欄 = 行.split('\t')
      const 文本 = (欄[0] ?? '').trim()
      const 碼 = (欄[1] ?? '').trim()
      if (!文本 || !是純字母碼(碼)) continue
      const 長 = 碼.length
      if (長 < 1 || 長 > 最大邊碼長) continue

      let 邊組 = 圖.表.get(碼)
      if (!邊組) {
        邊組 = []
        圖.表.set(碼, 邊組)
      }
      if (邊組.some(邊 => 邊.文本 === 文本)) continue
      const 名次 = 邊組.length + 1
      邊組.push({ 文本, 名次, 最優單字: false })
      長度集.add(長)
      圖.邊總數 += 1

      if ([...文本].length === 1) {
        const 既有 = 最優單字碼.get(文本)
        if (既有 === undefined || 長 < 既有.length) 最優單字碼.set(文本, 碼)
      }
    }

    for (const [碼, 邊組] of 圖.表) {
      if (碼.length < 2) continue
      for (const 邊 of 邊組) {
        邊.最優單字 = [...邊.文本].length === 1 && 最優單字碼.get(邊.文本) === 碼
      }
    }

    for (const 碼 of 圖.表.keys()) {
      if (碼.length < 2) continue
      for (let i = 1; i < 碼.length; i++) 圖.前綴.add(碼.slice(0, i))
    }

    圖.長度集合 = [...長度集].sort((a, b) => a - b)
    圖.最大長 = 圖.長度集合[圖.長度集合.length - 1] ?? 1

    for (const [碼, 邊組] of 圖.表) {
      for (const 邊 of 邊組) {
        const 拼 = 圖.拼法.get(邊.文本)
        if (拼) 拼.push(碼)
        else 圖.拼法.set(邊.文本, [碼])
        const 既有 = 圖.反查.get(邊.文本)
        if (
          既有 === undefined ||
          碼.length > 既有.length ||
          (碼.length === 既有.length && 碼 < 既有)
        ) {
          圖.反查.set(邊.文本, 碼)
        }
      }
    }
    for (const 拼 of 圖.拼法.values()) {
      拼.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
      let 寫 = 0
      for (let i = 0; i < 拼.length; i++) {
        if (i === 0 || 拼[i] !== 拼[i - 1]) 拼[寫++] = 拼[i] as string
      }
      拼.length = 寫
    }

    return 圖
  }

  /**
   * 由專案碼表建圖：單字用全碼表，詞用詞語全碼表（若有）。
   * 選重位數字與尾部上屏 `_` 先剥掉，只留編碼鍵。
   * 給了字頻/詞頻就按頻數降序入圖，讓同碼首選落在常用字上（名次=1 會被優先選用）。
   */
  static 由碼表(
    全碼表: 碼表型别,
    詞語表?: 碼表型别,
    詞頻?: Record<string, number>,
    字頻?: Record<string, number>
  ): 整句詞圖 {
    const 行: { 文本: string; 碼: string; 頻: number; 序: number }[] = []
    let 序 = 0
    for (const [字, 碼組] of 全碼表) {
      const 碼 = 剥選重(碼組[0] ?? '')
      if (碼) 行.push({ 文本: 字, 碼, 頻: 字頻?.[字] ?? 0, 序: 序++ })
    }
    if (詞語表) {
      for (const [詞, 碼組] of 詞語表) {
        const 碼 = 剥選重(碼組[0] ?? '')
        if (碼 && 詞.length > 1) 行.push({ 文本: 詞, 碼, 頻: 詞頻?.[詞] ?? 0, 序: 序++ })
      }
    }
    行.sort((a, b) => b.頻 - a.頻 || a.序 - b.序)
    return 整句詞圖.解析(行.map(項 => `${項.文本}\t${項.碼}`).join('\n'))
  }

  /** 該編碼下的邊（按名次升序） */
  取邊(碼: string): 詞圖邊[] | undefined {
    return this.表.get(碼)
  }

  /** 該編碼是否是某個更長編碼的真前綴 */
  是前綴(碼: string): boolean {
    return this.前綴.has(碼)
  }

  碼長集合(): number[] {
    return this.長度集合
  }

  get 最大碼長(): number {
    return this.最大長
  }

  get 邊數(): number {
    return this.邊總數
  }

  get 空(): boolean {
    return this.表.size === 0
  }

  /** 反查：該文本在表裏的完整編碼 */
  取碼(文本: string): string | undefined {
    return this.反查.get(文本)
  }

  /** 該文本的所有拼法，短的在前 */
  取拼法(文本: string): string[] {
    return this.拼法.get(文本) ?? []
  }

  /** 該編碼的首選（空格直接上屏的那個） */
  取首選(碼: string): string | undefined {
    const 邊組 = this.表.get(碼)
    if (!邊組 || 邊組.length === 0) return undefined
    let 最佳 = 邊組[0] as 詞圖邊
    for (const 邊 of 邊組) if (邊.名次 < 最佳.名次) 最佳 = 邊
    return 最佳.文本
  }
}

function 剥選重(編碼: string): string {
  return 編碼.replace(/[0-9]+$/, '').replace(/_+$/, '')
}
