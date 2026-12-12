/**
 * 碼表服務
 * 統一的碼表處理服務，負責解析、處理和生成各類碼表
 */

import type { 編碼預覽項 } from '../atoms/codeTable'
import type { 原始碼表型别, 碼表型别, 處理後的碼表結果介面, 頻率數據型别 } from '../types'
import { isInCJKToJ, loadCJKBlockData } from './charsetService'

// =============================================================================
// 類型定義
// =============================================================================

/**
 * 碼表處理選項介面
 *
 * @property 最大碼長 最大碼長
 * @property 編碼終止指示符列表 編碼終止指示符列表
 */
export interface 碼表處理選項介面 {
  最大碼長?: number // 預設爲 4
  編碼終止指示符列表?: string[] // 編碼終止指示符列表
}

/**
 * 逐行解析的落點統計
 *
 * 以前只回「一共認出多少字」，碼表裏被丢掉的那部分完全不可見：
 * 靈明官方表 124,082 行只出 101,984 字（兩萬多行是韓文音節、〇、康熙部首），
 * 用户只會覺得「解析少了」。把每類跳過原因數出來，界面才能説清楚。
 */
export interface 跳過行樣本 {
  行號: number
  内容: string
  原因: '無法分列' | '非單字' | '非漢字'
}

export interface 解析統計 {
  總行數: number
  /** 空行、`#`／`//` 註釋 */
  空行或註釋: number
  /** 分隔後不足兩列 */
  無法分列: number
  /** 第二列（或第一列）不是單個字符，通常是詞組 */
  非單字: number
  /** 單個字符但不在 CJK 區（韓文、〇、部首、私用區等） */
  非漢字: number
  /** 真正收進碼表的條目數（含同字多碼） */
  有效條目: number
  /** 被跳過行的前若干條樣本（每類有上限，供界面展開定位） */
  跳過樣本: 跳過行樣本[]
}

export interface 解析結果介面 {
  rawCodeTable: 原始碼表型别
  統計: 解析統計
}

/** 分隔符類型 → 正則，解析與列序探測共用一份，免得兩處寫得不一致 */
function 取分隔符正則(分隔符: '空格' | '製表符' | '逗號' | '分號'): RegExp {
  switch (分隔符) {
    case '製表符':
      return /\t+/
    case '逗號':
      return /,/
    case '分號':
      return /;/
    case '空格':
    default:
      return /\s+/
  }
}

// =============================================================================
// 碼表處理服務類
// =============================================================================

/**
 * 碼表處理服務
 * 提供碼表解析、處理和生成的完整功能
 */
export class 碼表處理服務 {
  private static 實例: 碼表處理服務
  private 已處理碼表: 處理後的碼表結果介面 | null = null
  private 處理選項: 碼表處理選項介面 | null = null

  private constructor() {}

  static getInstance(): 碼表處理服務 {
    if (!碼表處理服務.實例) {
      碼表處理服務.實例 = new 碼表處理服務()
    }
    return 碼表處理服務.實例
  }

  // ===========================================================================
  // 第一層：解析原始碼表文本
  // ===========================================================================

  /**
   * 解析碼表文本爲原始碼表（保持行順序）
   * @param 文本 碼表文本内容
   * @param 分隔符 分隔符類型（空格、製表符、逗號、分號）
   * @param 第一列類型 第一列類型（字符、編碼）
   */
  async 解析原始碼表文本(
    文本: string,
    分隔符: '空格' | '製表符' | '逗號' | '分號',
    第一列類型: '字符' | '編碼'
  ): Promise<解析結果介面> {
    // 先加載 CJK 區塊數據，確保 isInCJKToJ 可以正常工作
    await loadCJKBlockData()

    const rawCodeTable: 原始碼表型别 = new Map()
    const 行數組 = 文本.split('\n')
    // 文件末尾的换行會 split 出一個空串，不算一行——否則「讀入 124,083 行」比文件多 1
    if (行數組.length > 0 && 行數組[行數組.length - 1] === '') 行數組.pop()
    let 行索引 = 0

    const 分隔符正則 = 取分隔符正則(分隔符)

    const 統計: 解析統計 = {
      總行數: 行數組.length,
      空行或註釋: 0,
      無法分列: 0,
      非單字: 0,
      非漢字: 0,
      有效條目: 0,
      跳過樣本: [],
    }
    // 每類最多留 12 條：够看出「跳過的是什麽」，又不至于把十幾萬行都存下來
    const 樣本上限 = 12
    const 收樣本 = (行號: number, 内容: string, 原因: 跳過行樣本['原因']) => {
      if (統計.跳過樣本.filter(項 => 項.原因 === 原因).length >= 樣本上限) return
      統計.跳過樣本.push({ 行號, 内容: 内容.slice(0, 120), 原因 })
    }

    // 編碼 -> 字符 -> 位置的映射，邊解析邊建，不必先收臨時條目再跑兩遍
    const 編碼位置映射 = new Map<string, Map<string, number>>()

    for (let 行號 = 0; 行號 < 行數組.length; 行號++) {
      const 行 = 行數組[行號] ?? ''
      const 修剪後的行 = 行.trim()
      if (!修剪後的行 || 修剪後的行.startsWith('#') || 修剪後的行.startsWith('//')) {
        統計.空行或註釋 += 1
        continue
      }

      const 部分 = 修剪後的行.split(分隔符正則)
      if (部分.length < 2) {
        統計.無法分列 += 1
        收樣本(行號 + 1, 修剪後的行, '無法分列')
        continue
      }

      let 字符: string
      let 編碼: string

      if (第一列類型 === '字符') {
        const char = 部分[0]
        const code = 部分[1]
        if (!char || !code) {
          統計.無法分列 += 1
          收樣本(行號 + 1, 修剪後的行, '無法分列')
          continue
        }
        字符 = char
        編碼 = code
      } else {
        const code = 部分[0]
        const char = 部分[1]
        if (!code || !char) {
          統計.無法分列 += 1
          收樣本(行號 + 1, 修剪後的行, '無法分列')
          continue
        }
        編碼 = code
        字符 = char
      }

      if (Array.from(字符).length !== 1) {
        統計.非單字 += 1
        收樣本(行號 + 1, 修剪後的行, '非單字')
        continue
      }
      // 只處理 CJK 漢字（含擴展 A–J）；其他字符不參與形碼測評
      if (!isInCJKToJ(字符)) {
        統計.非漢字 += 1
        收樣本(行號 + 1, 修剪後的行, '非漢字')
        continue
      }

      統計.有效條目 += 1
      // 同一編碼下第幾個出現：位置 = 該編碼已收的字符數 + 1
      let 字符映射 = 編碼位置映射.get(編碼)
      if (!字符映射) {
        字符映射 = new Map()
        編碼位置映射.set(編碼, 字符映射)
      }
      let 位置 = 字符映射.get(字符)
      if (位置 === undefined) {
        位置 = 字符映射.size + 1
        字符映射.set(字符, 位置)
      }
      rawCodeTable.set(行索引++, [字符, 編碼, 位置])
    }

    return { rawCodeTable, 統計 }
  }

  /**
   * 探測碼表的列序
   *
   * 方案裏配的「第一列類型」是針對官方碼表的；用户自己導出的表、或者從别的
   * 工具（魔靈優化器等）拿到的表，經常是相反的列序。按錯的列序解析只會得到 0 條，
   * 而錯誤信息裏看不出是列序問題。這裏抽前幾百行，比一比兩列哪邊是單個漢字。
   *
   * @returns 判定出的列序；兩邊都像或都不像時返回 null（不瞎猜）
   */
  async 偵測碼表列序(
    文本: string,
    分隔符: '空格' | '製表符' | '逗號' | '分號'
  ): Promise<'字符' | '編碼' | null> {
    await loadCJKBlockData()
    const 分隔符正則 = 取分隔符正則(分隔符)
    const 行數組 = 文本.split('\n')

    let 左是漢字 = 0
    let 右是漢字 = 0
    let 採樣 = 0

    for (const 行 of 行數組) {
      if (採樣 >= 500) break
      const 修剪後的行 = 行.trim()
      if (!修剪後的行 || 修剪後的行.startsWith('#') || 修剪後的行.startsWith('//')) continue
      const 部分 = 修剪後的行.split(分隔符正則)
      if (部分.length < 2) continue
      const 左 = 部分[0]
      const 右 = 部分[1]
      if (!左 || !右) continue
      採樣 += 1
      if (Array.from(左).length === 1 && isInCJKToJ(左)) 左是漢字 += 1
      if (Array.from(右).length === 1 && isInCJKToJ(右)) 右是漢字 += 1
    }

    if (採樣 === 0) return null
    // 一邊明顯壓倒另一邊才下結論：5 倍差距，且至少命中 5 行
    if (左是漢字 >= 5 && 左是漢字 > 右是漢字 * 5) return '字符'
    if (右是漢字 >= 5 && 右是漢字 > 左是漢字 * 5) return '編碼'
    return null
  }

  // ===========================================================================
  // 第二層：處理原始碼表（生成四個輔助碼表）
  // ===========================================================================

  /**
   * 處理原始碼表，生成四個輔助碼表
   * @param 原始碼表 原始碼表（行號 -> [字符, 編碼, N選]）
   * @param options 處理選項
   */
  async 處理原始碼表(
    原始碼表: 原始碼表型别,
    options?: 碼表處理選項介面
  ): Promise<處理後的碼表結果介面> {
    const maxLength = options?.最大碼長 || 4
    const 編碼終止指示符列表 = options?.編碼終止指示符列表
    const 是否存在編碼終止指示符 = !!(編碼終止指示符列表 && 編碼終止指示符列表.length > 0)

    // 初始化四個輔助碼表
    const full: 碼表型别 = new Map()
    const short: 碼表型别 = new Map()
    const 全碼加選重鍵表: 碼表型别 = new Map()
    const 簡碼加選重鍵表: 碼表型别 = new Map()

    // 追蹤每個字符的最大和最小編碼長度
    const maxCodeLengthMap = new Map<string, number>()
    const minCodeLengthMap = new Map<string, number>()

    // 計算全局最大碼長
    let globalMaxLength = 0
    for (const [, [, code]] of 原始碼表) {
      globalMaxLength = Math.max(globalMaxLength, code.length)
    }

    // 保存處理選項
    this.處理選項 = { 最大碼長: maxLength, 編碼終止指示符列表 }

    // 按行號順序遍歷 原始碼表
    const sortedEntries = Array.from(原始碼表.entries()).sort((a, b) => a[0] - b[0])

    for (const [, [char, code, position]] of sortedEntries) {
      // 只處理單個 CJK 漢字
      if (!isSingleChar(char) || !isInCJKToJ(char)) {
        continue
      }

      const codeLength = code.length
      const currentMaxLength = maxCodeLengthMap.get(char)
      const currentMinLength = minCodeLengthMap.get(char)

      // 生成帶選重的編碼
      const codeWithSelection = this.生成帶選重鍵的編碼(
        code,
        position,
        codeLength,
        maxLength,
        是否存在編碼終止指示符,
        編碼終止指示符列表
      )

      // 首次遇到該字符
      if (currentMaxLength === undefined) {
        full.set(char, [code])
        short.set(char, [code])
        全碼加選重鍵表.set(char, [codeWithSelection])
        簡碼加選重鍵表.set(char, [codeWithSelection])
        maxCodeLengthMap.set(char, codeLength)
        minCodeLengthMap.set(char, codeLength)
        continue
      }

      // 如果新編碼長度嚴格大於當前最大編碼長度
      if (codeLength > currentMaxLength) {
        full.delete(char)
        全碼加選重鍵表.delete(char)
        full.set(char, [code])
        全碼加選重鍵表.set(char, [codeWithSelection])
        maxCodeLengthMap.set(char, codeLength)
      }

      // 如果新編碼長度嚴格小於當前最小編碼長度
      if (codeLength < currentMinLength!) {
        short.delete(char)
        簡碼加選重鍵表.delete(char)
        short.set(char, [code])
        簡碼加選重鍵表.set(char, [codeWithSelection])
        minCodeLengthMap.set(char, codeLength)
      }
    }

    this.已處理碼表 = {
      全碼表: full,
      簡碼表: short,
      全碼加選重鍵表,
      簡碼加選重鍵表,
    }

    return this.已處理碼表
  }

  // ===========================================================================
  // 詞語碼表生成（保留功能）
  // ===========================================================================

  /**
   * 生成詞語全碼輔助碼表（帶選重鍵）
   * 單字詞使用全碼，多字詞從全碼截取
   * @param wordFreq 歸一化後的詞頻表（按頻數降序排列）
   * @param fullCodeTable 單字全碼表
   * @returns 詞語碼表 Map<詞語, [編碼+選重鍵]>
   */
  生成詞語全碼表(wordFreq: 頻率數據型别, fullCodeTable: 碼表型别): 碼表型别 {
    const 詞語全碼加選重鍵表: 碼表型别 = new Map()

    // 獲取處理選項
    const options = this.處理選項
    if (!options) {
      console.warn('[碼表處理服務] 處理選項未設置，無法生成詞語碼表')
      return 詞語全碼加選重鍵表
    }

    const { 最大碼長: maxLength = 4, 編碼終止指示符列表 } = options
    const 是否存在編碼終止指示符 = !!(編碼終止指示符列表 && 編碼終止指示符列表.length > 0)

    // 用於追蹤每個編碼的出現次數（選重位置）
    const codePositionMap = new Map<string, number>()

    // 詞頻表已經按頻數降序排列，直接遍歷
    for (const [word] of Object.entries(wordFreq)) {
      // 生成詞語編碼
      const code = this.生成詞語編碼(word, fullCodeTable)
      if (!code) continue

      // 獲取當前編碼的選重位置
      const position = (codePositionMap.get(code) || 0) + 1
      codePositionMap.set(code, position)

      // 生成帶選重鍵的編碼
      const codeWithSelection = this.生成帶選重鍵的編碼(
        code,
        position,
        code.length,
        maxLength,
        是否存在編碼終止指示符,
        編碼終止指示符列表
      )

      詞語全碼加選重鍵表.set(word, [codeWithSelection])
    }

    console.log(`[碼表處理服務] 詞語全碼表生成完成，共 ${詞語全碼加選重鍵表.size} 個詞語`)
    return 詞語全碼加選重鍵表
  }

  /**
   * 生成詞語簡碼輔助碼表（帶選重鍵）
   * 單字詞使用簡碼，多字詞從全碼截取
   * @param wordFreq 歸一化後的詞頻表（按頻數降序排列）
   * @param fullCodeTable 單字全碼表
   * @param shortCodeTable 單字簡碼表
   * @returns 詞語碼表 Map<詞語, [編碼+選重鍵]>
   */
  生成詞語簡碼表(
    wordFreq: 頻率數據型别,
    fullCodeTable: 碼表型别,
    shortCodeTable: 碼表型别
  ): 碼表型别 {
    const 詞語簡碼加選重鍵表: 碼表型别 = new Map()

    // 獲取處理選項
    const options = this.處理選項
    if (!options) {
      console.warn('[碼表處理服務] 處理選項未設置，無法生成詞語簡碼表')
      return 詞語簡碼加選重鍵表
    }

    const { 最大碼長: maxLength = 4, 編碼終止指示符列表 } = options
    const 是否存在編碼終止指示符 = !!(編碼終止指示符列表 && 編碼終止指示符列表.length > 0)

    // 用於追蹤每個編碼的出現次數（選重位置）
    const codePositionMap = new Map<string, number>()

    // 詞頻表已經按頻數降序排列，直接遍歷
    for (const [word] of Object.entries(wordFreq)) {
      // 生成詞語編碼（單字詞使用簡碼）
      const code = this.生成詞語編碼(word, fullCodeTable, shortCodeTable, true)
      if (!code) continue

      // 獲取當前編碼的選重位置
      const position = (codePositionMap.get(code) || 0) + 1
      codePositionMap.set(code, position)

      // 生成帶選重鍵的編碼
      const codeWithSelection = this.生成帶選重鍵的編碼(
        code,
        position,
        code.length,
        maxLength,
        是否存在編碼終止指示符,
        編碼終止指示符列表
      )

      詞語簡碼加選重鍵表.set(word, [codeWithSelection])
    }

    console.log(`[碼表處理服務] 詞語簡碼表生成完成，共 ${詞語簡碼加選重鍵表.size} 個詞語`)
    return 詞語簡碼加選重鍵表
  }

  // ===========================================================================
  // 工具方法
  // ===========================================================================

  /**
   * 生成帶選重鍵的編碼
   */
  private 生成帶選重鍵的編碼(
    code: string,
    position: number,
    codeLength: number,
    maxLength: number,
    是否存在編碼終止指示符: boolean,
    編碼終止指示符列表?: string[]
  ): string {
    let processedCode = code

    // N選爲1的特殊處理
    if (position === 1) {
      // 存在編碼終止指示符的特殊處理邏輯
      if (是否存在編碼終止指示符 && 編碼終止指示符列表 && codeLength < maxLength) {
        const lastChar = code.slice(-1)
        const needsUnderscore = !編碼終止指示符列表.includes(lastChar) && lastChar !== '_'
        if (needsUnderscore) {
          processedCode = code + '_'
        }
      } else if (!是否存在編碼終止指示符 && codeLength < maxLength) {
        // 不存在編碼終止指示符：首選且未達到最大碼長時補充下劃線
        processedCode = code + '_'
      }
    }

    // 如果不是首選（position > 1），添加選擇鍵
    if (position > 1) {
      processedCode += position.toString()
    }

    return processedCode
  }

  /**
   * 生成詞語編碼（根據詞長使用不同規則）
   * @param word 詞語
   * @param fullCodeTable 單字全碼表
   * @param shortCodeTable 單字簡碼表（可選）
   * @param useShortCode 單字詞是否使用簡碼（默認false）
   */
  private 生成詞語編碼(
    word: string,
    fullCodeTable: 碼表型别,
    shortCodeTable?: 碼表型别,
    useShortCode: boolean = false
  ): string {
    try {
      const len = word.length
      if (len === 1) {
        // 單字：根據useShortCode決定使用全碼還是簡碼
        if (useShortCode && shortCodeTable) {
          const codes = shortCodeTable.get(word)
          const firstCode = codes && codes.length > 0 ? codes[0] : undefined
          return firstCode || ''
        } else {
          const codes = fullCodeTable.get(word)
          const firstCode = codes && codes.length > 0 ? codes[0] : undefined
          return firstCode || ''
        }
      } else if (len === 2) {
        // 兩字詞：兩個字各取前兩碼
        const char1 = word[0]
        const char2 = word[1]
        if (!char1 || !char2) return ''
        const code1 = fullCodeTable.get(char1)?.[0] || ''
        const code2 = fullCodeTable.get(char2)?.[0] || ''
        return code1.slice(0, 2) + code2.slice(0, 2)
      } else if (len === 3) {
        // 三字詞：首二字各取一碼，第三字兩碼
        const char1 = word[0]
        const char2 = word[1]
        const char3 = word[2]
        if (!char1 || !char2 || !char3) return ''
        const code1 = fullCodeTable.get(char1)?.[0] || ''
        const code2 = fullCodeTable.get(char2)?.[0] || ''
        const code3 = fullCodeTable.get(char3)?.[0] || ''
        return code1.slice(0, 1) + code2.slice(0, 1) + code3.slice(0, 2)
      } else {
        // 四字及以上：首二三末各取第一碼
        const char1 = word[0]
        const char2 = word[1]
        const char3 = word[2]
        const charLast = word[len - 1]
        if (!char1 || !char2 || !char3 || !charLast) return ''
        const code1 = fullCodeTable.get(char1)?.[0] || ''
        const code2 = fullCodeTable.get(char2)?.[0] || ''
        const code3 = fullCodeTable.get(char3)?.[0] || ''
        const codeLast = fullCodeTable.get(charLast)?.[0] || ''
        return code1.slice(0, 1) + code2.slice(0, 1) + code3.slice(0, 1) + codeLast.slice(0, 1)
      }
    } catch {
      return ''
    }
  }

  // ===========================================================================
  // 緩存管理
  // ===========================================================================

  /**
   * 獲取已處理的碼表
   */
  獲取已處理碼表(): 處理後的碼表結果介面 | null {
    return this.已處理碼表
  }

  /**
   * 獲取處理選項
   */
  獲取處理選項(): 碼表處理選項介面 | null {
    return this.處理選項
  }

  /**
   * 獲取特定類型的碼表
   */
  獲取碼表(type: '全碼表' | '簡碼表' | '全碼加選重鍵表' | '簡碼加選重鍵表'): 碼表型别 | null {
    if (!this.已處理碼表) {
      return null
    }
    return this.已處理碼表[type]
  }

  /**
   * 檢查是否有可用的處理結果
   */
  是否有已處理碼表(): boolean {
    return this.已處理碼表 !== null
  }

  /**
   * 清除緩存的處理結果
   */
  清除緩存(): void {
    this.已處理碼表 = null
    this.處理選項 = null
  }
}

// 導出單例實例
export const 碼表處理服務實例 = 碼表處理服務.getInstance()

// =============================================================================
// [保留功能] 碼表清理工具
// 注意：這些功能來自舊 Vue 架構，暫時保留以備後用
// =============================================================================

/**
 * 碼表清理選項
 */
export interface 碼表清理選項 {
  singleCharOnly?: boolean // 是否只保留單字
  codeStrategy: 'longest' | 'shortest' | 'all' // 編碼選擇策略
  removeEmptyCodes?: boolean // 是否移除空編碼
  minCodeLength?: number // 最小編碼長度
  maxCodeLength?: number // 最大編碼長度
}

/**
 * 清理結果
 */
export interface 清理結果 {
  codeTable: 碼表型别 // 清理後的碼表
  stats: {
    originalChars: number // 原始字符數
    cleanedChars: number // 清理後字符數
    removedChars: number // 移除的字符數
    originalCodes: number // 原始編碼總數
    cleanedCodes: number // 清理後編碼總數
  }
  removedChars: string[] // 被移除的字符列表
}

/**
 * 簡單的單字符檢查函數
 *
 * 零分配实现：Array.from(char).length === 1 会为每个字符创建一个临时数组，
 * 在 10 萬字符級的遍歷裏是可觀的分配開銷。等價的碼點判斷：
 * - 長度 1：BMP 字符，必爲單碼點；
 * - 長度 2：僅當是高代理項 + 低代理項時才是單碼點（CJK 擴 B 及以上）。
 */
function isSingleChar(char: string): boolean {
  if (char.length === 1) return true
  return (
    char.length === 2 &&
    char.charCodeAt(0) >= 0xd800 &&
    char.charCodeAt(0) <= 0xdbff &&
    char.charCodeAt(1) >= 0xdc00 &&
    char.charCodeAt(1) <= 0xdfff
  )
}

/**
 * 是否多於一個碼點，等價於 Array.from(char).length > 1，同樣零分配。
 */
function 碼點數大於一(char: string): boolean {
  if (char.length > 2) return true
  if (char.length === 2) {
    return !(
      char.charCodeAt(0) >= 0xd800 &&
      char.charCodeAt(0) <= 0xdbff &&
      char.charCodeAt(1) >= 0xdc00 &&
      char.charCodeAt(1) <= 0xdfff
    )
  }
  return false
}

/**
 * 清理碼表
 * @param rawCodeTable 原始碼表
 * @param options 清理選項
 * @returns 清理結果
 */
export function 清理碼表(rawCodeTable: 碼表型别, options: 碼表清理選項): 清理結果 {
  const {
    singleCharOnly = true,
    codeStrategy,
    removeEmptyCodes = true,
    minCodeLength = 1,
    maxCodeLength = 10,
  } = options

  const cleanedCodeTable = new Map<string, string[]>()
  const removedChars: string[] = []

  let originalCodes = 0
  let cleanedCodes = 0

  // 計算原始編碼總數
  for (const codes of rawCodeTable.values()) {
    originalCodes += codes.length
  }

  // 處理每個字符
  for (const [char, codes] of rawCodeTable.entries()) {
    // 檢查是否只保留單字
    if (singleCharOnly && !isSingleChar(char)) {
      removedChars.push(char)
      continue
    }

    // 過濾編碼
    let filteredCodes = codes.filter(code => {
      if (removeEmptyCodes && !code.trim()) return false
      if (code.length < minCodeLength) return false
      if (code.length > maxCodeLength) return false
      return true
    })

    // 如果没有有效編碼，跳過該字符
    if (filteredCodes.length === 0) {
      removedChars.push(char)
      continue
    }

    // 根據策略選擇編碼
    let selectedCodes: string[]

    switch (codeStrategy) {
      case 'longest': {
        const maxLength = Math.max(...filteredCodes.map(code => code.length))
        selectedCodes = filteredCodes.filter(code => code.length === maxLength)
        const firstCode = selectedCodes[0]
        selectedCodes = firstCode ? [firstCode] : []
        break
      }

      case 'shortest': {
        const minLength = Math.min(...filteredCodes.map(code => code.length))
        selectedCodes = filteredCodes.filter(code => code.length === minLength)
        const firstCode = selectedCodes[0]
        selectedCodes = firstCode ? [firstCode] : []
        break
      }

      case 'all':
        selectedCodes = filteredCodes
        break

      default:
        throw new Error(`未知的編碼策略: ${codeStrategy}`)
    }

    cleanedCodeTable.set(char, selectedCodes)
    cleanedCodes += selectedCodes.length
  }

  return {
    codeTable: cleanedCodeTable,
    stats: {
      originalChars: rawCodeTable.size,
      cleanedChars: cleanedCodeTable.size,
      removedChars: removedChars.length,
      originalCodes,
      cleanedCodes,
    },
    removedChars,
  }
}

/**
 * 驗證碼表格式
 * @param codeTable 要驗證的碼表
 * @returns 驗證結果
 */
export function 驗證碼表(codeTable: 碼表型别): {
  isValid: boolean
  errors: string[]
  warnings: string[]
} {
  const errors: string[] = []
  const warnings: string[] = []

  for (const [char, codes] of codeTable.entries()) {
    if (!char) {
      errors.push('發現空字符')
    }

    if (碼點數大於一(char)) {
      warnings.push(`字符 "${char}" 不是單字符`)
    }

    if (!codes || codes.length === 0) {
      errors.push(`字符 "${char}" 没有編碼`)
    } else {
      for (const code of codes) {
        if (!code || !code.trim()) {
          errors.push(`字符 "${char}" 有空編碼`)
        }
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  }
}

/**
 * 獲取碼表統計信息
 * @param codeTable 碼表
 * @returns 統計信息
 */
export function 獲取碼表統計(codeTable: 碼表型别): {
  totalChars: number
  totalCodes: number
  avgCodesPerChar: number
  codeLengthDistribution: Map<number, number>
  charTypes: {
    singleChars: number
    multiChars: number
    cjkChars: number
  }
} {
  let totalCodes = 0
  let singleChars = 0
  let multiChars = 0
  let cjkChars = 0
  const codeLengthDistribution = new Map<number, number>()

  for (const [char, codes] of codeTable.entries()) {
    totalCodes += codes.length

    if (isSingleChar(char)) {
      singleChars++
      if (isInCJKToJ(char)) {
        cjkChars++
      }
    } else {
      multiChars++
    }

    for (const code of codes) {
      const length = code.length
      codeLengthDistribution.set(length, (codeLengthDistribution.get(length) || 0) + 1)
    }
  }

  return {
    totalChars: codeTable.size,
    totalCodes,
    avgCodesPerChar: Math.round((totalCodes / codeTable.size) * 100) / 100,
    codeLengthDistribution,
    charTypes: {
      singleChars,
      multiChars,
      cjkChars,
    },
  }
}

/**
 * 由處理後的碼表生成首頁的編碼預覽（每個字符一行）。
 * 上傳解析與「恢復上次碼表」兩條路徑共用，免得兩處各寫一遍遍歷邏輯。
 */
export function 生成編碼預覽(處理結果: 處理後的碼表結果介面): 編碼預覽項[] {
  const 預覽項: 編碼預覽項[] = []
  for (const [字符, 全碼數組] of 處理結果.全碼表.entries()) {
    預覽項.push({
      char: 字符,
      fullCode: 全碼數組[0] || '-',
      shortCode: 處理結果.簡碼表.get(字符)?.[0] || '-',
      全碼加選重鍵表: 處理結果.全碼加選重鍵表.get(字符)?.[0] || '-',
      簡碼加選重鍵表: 處理結果.簡碼加選重鍵表.get(字符)?.[0] || '-',
    })
  }
  return 預覽項
}
