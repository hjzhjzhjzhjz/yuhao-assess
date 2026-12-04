/**
 * 整句自動上屏（移植自 Hime `sentence/auto_commit.rs`，SPEC §7.6）
 *
 * 兩條機制，都受「自動上屏」開關門控：
 *
 * - **概率提前上屏**：每敲一鍵重解整段碼，量各「止於閉合原始邊界的文本前綴」
 *   承載的整句後驗份額。連續多代穩定持有高份額即「成熟」→ 上屏，未消費的鍵尾
 *   留在組字區繼續打。前 4 鍵不計證據；beam 去重截斷使本代證據作廢，唯有接近
 *   鍵流上限時例外（近頂回退）。
 * - **空碼上屏**：上一碼可完整解碼，但新字母讓剩餘尾段無法被任何詞圖邊覆蓋、
 *   且末段不再是合法碼前綴時，提交上一碼的首選，保留新字母作新碼起點。
 */

import type { 前綴證據, 整句候選, 整句解碼器, 解碼結果 } from './decoder'
import { 可用邊, 有字母, 規範化, 解析記號 } from './decoder'
import type { 整句詞圖 } from './lexicon'

const 前幾鍵豁免 = 4
const 份額門檻 = 0.995
const 強確認份額 = 0.99999
const 需連續代數 = 3
const 需強確認數 = 2
const 中性間隔上限 = 3
const 保留碼長 = 3
const 近頂代數 = 5
const 近頂份額 = 0.9
/** 開啓自動上屏時的鍵流上限（與 Hime 一致） */
export const 自動上屏鍵流上限 = 64

export interface 自動上屏結果 {
  文本: string
  /** 上屏後留在組字區的碼尾 */
  保留碼: string
}

interface 追蹤器 {
  文本: string
  字數: number
  原始長度: number
  證據代數: number
  強確認數: number
  間隔數: number
  最近份額: number
}

interface 空碼待定 {
  候選文本: string
  基礎原始長度: number
  末段起點: number
}

export class 整句自動上屏 {
  private 解碼器: 整句解碼器
  private 詞圖: 整句詞圖
  private 追蹤 = new Map<string, 追蹤器>()
  private 上次原文 = ''
  private 上次自動上屏長 = 0
  private 空碼: 空碼待定 | null = null
  private 已掛起 = false
  private 會話鍵數 = 0

  constructor(解碼器: 整句解碼器) {
    this.解碼器 = 解碼器
    this.詞圖 = 解碼器.詞圖
  }

  /** 字母追加後調用；返回要上屏的片段與保留碼，或 null 表示繼續組字 */
  按鍵(原文: string, 追加字母: boolean, 開啓: boolean, 上下文 = ''): 自動上屏結果 | null {
    this.會話鍵數 += 1
    if (!開啓) {
      this.清證據()
      this.空碼 = null
      return null
    }
    if (規範化(原文) === null) {
      this.清證據()
      this.空碼 = null
      return null
    }
    if (追加字母 && !this.已掛起) {
      const 結果 = this.試空碼上屏(原文, 上下文)
      if (結果) return 結果
    } else {
      this.空碼 = null
    }
    if (!this.已掛起) return this.試提前上屏(原文, 上下文)
    this.清證據()
    return null
  }

  /** 翻頁 / 手動選字：本條整句内掛起自動上屏 */
  掛起(): void {
    this.清證據()
    this.已掛起 = true
    this.空碼 = null
  }

  /** 退格或改碼：證據作廢，但會話保持可用 */
  證據失效(): void {
    this.清證據()
    this.空碼 = null
  }

  /** 整碼被消費（空格 / 數字 / Esc / 回車）：清空全部狀態 */
  重置(): void {
    this.追蹤.clear()
    this.上次原文 = ''
    this.上次自動上屏長 = 0
    this.空碼 = null
    this.已掛起 = false
    this.會話鍵數 = 0
  }

  private 清證據(): void {
    this.追蹤.clear()
    this.上次原文 = ''
  }

  private 試提前上屏(原文: string, 上下文: string): 自動上屏結果 | null {
    if (this.會話鍵數 <= 前幾鍵豁免) {
      this.清證據()
      return null
    }
    const 解碼 = this.解碼器.解碼含證據(原文, 上下文, true)
    const 證據 = 解碼.證據
    const 近頂 = 原文.length >= 自動上屏鍵流上限 - 近頂代數
    if (證據.confidenceTruncated && !近頂) {
      this.清證據()
      return null
    }
    if (this.上次原文 === 原文) return this.提交成熟或近頂回退(原文, 解碼)

    const 延續上代 =
      this.上次原文 === '' ||
      (原文.length === this.上次原文.length + 1 && 原文.startsWith(this.上次原文))
    if (!延續上代) this.追蹤.clear()
    this.上次原文 = 原文

    const 最低份額 = 近頂 ? 近頂份額 : 份額門檻
    const 合併未完成尾 = 證據.mergedIncompleteTail

    const 合格: 前綴證據[] = []
    for (const 前綴 of 證據.prefixes) {
      if (前綴.文本 === '') continue
      const 閉合 = 前綴.邊界閉合 || (近頂 && 前綴.邊界份額 >= 近頂份額)
      if (!閉合) continue
      if (前綴.份額 < 最低份額) continue
      if (前綴.原始長度 === 0 || 前綴.原始長度 >= 原文.length) continue
      if (前綴.字數 === 0) continue
      if (!合併未完成尾 && !this.前綴屬於可見(前綴, 解碼.候選)) continue
      合格.push(前綴)
    }

    if (合格.length === 0 && (證據.neutralLowConfidence || 合併未完成尾)) {
      this.保留追蹤不計代(證據.prefixes)
      return this.提交成熟或近頂回退(原文, 解碼)
    }

    const 下代 = new Map<string, 追蹤器>()
    for (const 前綴 of 合格) {
      const 鍵 = `${前綴.文本}\u001f${前綴.原始長度}`
      const 既有 = this.追蹤.get(鍵)
      const 追蹤: 追蹤器 = 既有 ?? {
        文本: 前綴.文本,
        字數: 前綴.字數,
        原始長度: 前綴.原始長度,
        證據代數: 0,
        強確認數: 0,
        間隔數: 0,
        最近份額: 0,
      }
      追蹤.證據代數 = Math.min(需連續代數, 追蹤.證據代數 + 1)
      追蹤.強確認數 = 前綴.份額 >= 強確認份額 ? Math.min(需強確認數, 追蹤.強確認數 + 1) : 0
      追蹤.間隔數 = 0
      追蹤.最近份額 = 前綴.份額
      下代.set(鍵, 追蹤)
    }
    this.追蹤 = 下代
    return this.提交成熟或近頂回退(原文, 解碼)
  }

  /** 中性代（低置信或合併了未完成尾）：保留既有追蹤但不計代 */
  private 保留追蹤不計代(前綴列: 前綴證據[]): void {
    const 下代 = new Map<string, 追蹤器>()
    for (const [鍵, 追蹤] of this.追蹤) {
      if (this.被更好的前綴否定(追蹤, 前綴列)) continue
      const 當前 = 前綴列.find(前 => 前.文本 === 追蹤.文本 && 前.原始長度 === 追蹤.原始長度)
      if (!當前) continue
      追蹤.間隔數 += 1
      if (追蹤.間隔數 <= 中性間隔上限) {
        追蹤.最近份額 = 當前.份額
        下代.set(鍵, 追蹤)
      }
    }
    this.追蹤 = 下代
  }

  /** 有另一條共享更短詞幹、支持度更高的前綴時，這條追蹤被否定 */
  private 被更好的前綴否定(追蹤: 追蹤器, 前綴列: 前綴證據[]): boolean {
    if (前綴列.length === 0) return false
    const 自身 = 前綴列.find(前 => 前.文本 === 追蹤.文本 && 前.原始長度 === 追蹤.原始長度)
    const 自身份額 = 自身?.份額 ?? 0
    const 字數 = [...追蹤.文本].length
    for (const 前綴 of 前綴列) {
      if (前綴.文本 === '' || 前綴.文本 === 追蹤.文本) continue
      if (追蹤.文本.startsWith(前綴.文本) || 前綴.文本.startsWith(追蹤.文本)) continue
      let 同幹 = 0
      const 甲 = [...追蹤.文本]
      const 乙 = [...前綴.文本]
      while (同幹 < 甲.length && 同幹 < 乙.length && 甲[同幹] === 乙[同幹]) 同幹 += 1
      if (同幹 > 0 && 同幹 < 字數 && (!自身 || 前綴.份額 > 自身份額)) return true
    }
    return false
  }

  private 提交成熟或近頂回退(原文: string, 解碼: 解碼結果): 自動上屏結果 | null {
    return this.提交成熟前綴(原文) ?? this.近頂兜底(原文, 解碼)
  }

  private 提交成熟前綴(原文: string): 自動上屏結果 | null {
    const 近頂 = 原文.length >= 自動上屏鍵流上限 - 近頂代數
    const 需代數 = 近頂 ? 1 : 需連續代數
    let 最佳: 追蹤器 | null = null
    for (const 追蹤 of this.追蹤.values()) {
      const 成熟 = 追蹤.證據代數 >= 需代數 || 追蹤.強確認數 >= 需強確認數
      const 合適 =
        追蹤.原始長度 > 0 &&
        追蹤.原始長度 <= 原文.length &&
        原文.length >= 追蹤.原始長度 + 保留碼長 &&
        追蹤.字數 > 0
      if (成熟 && 合適 && (最佳 === null || this.追蹤更優(追蹤, 最佳))) 最佳 = 追蹤
    }
    if (!最佳) return null
    if (!近頂 && 原文.length < this.上次自動上屏長 + 保留碼長) return null
    if (最佳.文本 === '') return null
    return this.提交(原文, 最佳.文本, 最佳.原始長度)
  }

  private 追蹤更優(甲: 追蹤器, 乙: 追蹤器): boolean {
    if (甲.字數 !== 乙.字數) return 甲.字數 > 乙.字數
    if (甲.最近份額 !== 乙.最近份額) return 甲.最近份額 > 乙.最近份額
    return 甲.原始長度 < 乙.原始長度
  }

  private 近頂兜底(原文: string, 解碼: 解碼結果): 自動上屏結果 | null {
    if (原文.length < 自動上屏鍵流上限 - 近頂代數 || 原文.length < 保留碼長 + 1) return null
    const 首位 = 解碼.候選[0]
    if (!首位) return null
    const 上限 = 原文.length - 保留碼長
    for (let i = 首位.邊界.length - 1; i >= 0; i--) {
      const 邊 = 首位.邊界[i]
      if (!邊) continue
      const [長, 文本] = 邊
      if (長 > 0 && 長 <= 上限 && 文本 !== '') return this.提交(原文, 文本, 長)
    }
    return null
  }

  private 提交(原文: string, 文本: string, 消費長: number): 自動上屏結果 {
    this.上次自動上屏長 = 消費長
    this.清證據()
    this.空碼 = null
    return { 文本, 保留碼: 原文.slice(消費長) }
  }

  // ---- 空碼上屏 ----

  private 試空碼上屏(原文: string, 上下文: string): 自動上屏結果 | null {
    if (原文.length < 2) return null
    const 前一碼 = 原文.slice(0, -1)
    const 待定 = this.空碼 ?? this.捕獲空碼候選(前一碼, 上下文)
    if (!待定) return null
    this.空碼 = 待定

    if (this.可完整覆蓋(原文)) {
      this.空碼 = null
      return null
    }
    if (待定.基礎原始長度 >= 原文.length || 待定.末段起點 >= 原文.length) {
      this.空碼 = null
      return null
    }
    const 延伸 = 原文.slice(待定.末段起點)
    if (this.詞圖.是前綴(延伸)) return null
    if (待定.候選文本 === '') {
      this.空碼 = null
      return null
    }

    this.上次自動上屏長 = 待定.基礎原始長度
    this.追蹤.clear()
    this.上次原文 = ''
    this.已掛起 = false
    this.空碼 = null
    return { 文本: 待定.候選文本, 保留碼: 原文.slice(待定.基礎原始長度) }
  }

  private 捕獲空碼候選(前一碼: string, 上下文: string): 空碼待定 | null {
    const 解碼 = this.解碼器.解碼含證據(前一碼, 上下文, true)
    const 可見首位 = 解碼.候選[0]
    if (!可見首位) return null
    const 受限 = !this.含選擇記號(前一碼)
    const 首個 = 解碼.候選.find(候 => !受限 || 候.最大名次 <= 1)
    if (!首個 || 首個.文本 === '') return null

    const 同組 = 解碼.候選.filter(候 => !受限 || 候.最大名次 <= 1)
    if (同組.length > 1) {
      if (解碼.證據.confidenceTruncated) return null
      if (首個.文本 !== 可見首位.文本) return null
      let 最大 = -Infinity
      for (const 候 of 同組) if (候.置信 > 最大) 最大 = 候.置信
      let 總 = 0
      let 自身 = 0
      for (const 候 of 同組) {
        const 質 = Math.exp(候.置信 - 最大)
        總 += 質
        if (候 === 首個) 自身 += 質
      }
      if (總 <= 0 || 自身 / 總 < 強確認份額) return null
    }
    const 邊界 = 首個.邊界
    const 末段起點 = 邊界.length > 1 ? (邊界[邊界.length - 2]?.[0] ?? 0) : 0
    return { 候選文本: 首個.文本, 基礎原始長度: 前一碼.length, 末段起點 }
  }

  private 可完整覆蓋(原文: string): boolean {
    const 規範 = 規範化(原文)
    if (規範 === null || 規範.length === 0) return false
    const 長 = 規範.length
    const 可達 = new Array<boolean>(長 + 1).fill(false)
    可達[0] = true
    for (let 位置 = 0; 位置 < 長; 位置++) {
      if (!可達[位置]) continue
      for (const 碼長 of this.詞圖.碼長集合()) {
        const 結束 = 位置 + 碼長
        if (結束 > 長) continue
        const [名次, 消費末] = 解析記號(規範, 結束)
        if (消費末 > 長) continue
        if (長 > 1 && 消費末 - 位置 < 2) continue
        const 邊組 = this.詞圖.取邊(規範.slice(位置, 結束))
        if (!邊組) continue
        const 整段單邊 = 位置 === 0 && 消費末 === 長
        if (可用邊(邊組, 名次, 整段單邊, true).length > 0) 可達[消費末] = true
      }
    }
    return 可達[長] === true
  }

  private 含選擇記號(碼: string): boolean {
    return /[;'0-9]/.test(碼)
  }

  /** 該前綴是否落在某個可見候選的路徑上（用户真的看得到它） */
  private 前綴屬於可見(前綴: 前綴證據, 候選: 整句候選[]): boolean {
    return 候選.some(
      候 =>
        候.文本.startsWith(前綴.文本) &&
        候.邊界.some(([長, 文本]) => 長 === 前綴.原始長度 && 文本 === 前綴.文本)
    )
  }
}
