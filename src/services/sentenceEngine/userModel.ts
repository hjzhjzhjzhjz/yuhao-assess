/**
 * 用户模型 `user.hng`（移植自 Hime `user_ngram.rs`）
 *
 * 與整句模型同一個 HFNGMF v1 容器，但行質量存的是**計數**（`code_bits = 16`，
 * λ 欄放語境總量），meta 帶 `"hime-kind":"user-ngram"`。打分是概率空間插值：
 *
 * ```text
 * α             = min(0.35, T(prev1) / (T(prev1) + 8))
 * p_uni(c)      = (c(c)   + 4·p_general(c)) / (N + 4)
 * p_bi(c|w)     = (c(w,c) + 2·p_uni(c))     / (T(w) + 2)
 * p_user(c|v,w) = (c(v,w,c) + 4·p_bi(c|w))  / (T(v,w) + 4)
 * logp          = ln((1 − α)·e^base + α·p_user)
 * ```
 *
 * 語境從未出現時返回 `undefined`，調用方原樣保留默認模型的分數——空模型下
 * 排序與没有這功能時逐位相同。
 */

import { CP_BOS, CP_EOS, 數值轉bf16, 用户模型標記 } from './hfngmf'

const 最大詞表 = 0xfffe
const α上限 = 0.35
const 語境常數 = 8
const 三元折扣 = 4
const 二元折扣 = 2
const 一元常數 = 4
const 一元上限 = 20000
const 二元上限 = 200000
const 三元上限 = 400000

export type 用户表類别 = 'char' | 'bigram' | 'trigram'
export type 編緝動作 = 'add' | 'set' | 'delete' | 'clear'

export interface 用户條目 {
  類别: 用户表類别
  鍵: string
  前二: string
  前一: string
  字: string
  次數: number
  總量: number
}

export interface 用户統計 {
  一元: number
  二元: number
  三元: number
  總字數: number
  詞表: number
  字節: number
  構建時間: number
}

export interface 編緝請求 {
  動作: 編緝動作
  類别: 用户表類别
  前二?: string
  前一?: string
  字: string
  次數?: number
}

function 可取(cp: number): boolean {
  return cp >= 0x20 && cp < 0x10000 && cp !== CP_BOS && cp !== CP_EOS && cp !== 0x7f
}

function 有漢字(文本: string): boolean {
  for (const 字 of 文本) {
    const cp = 字.codePointAt(0) ?? 0
    if (
      (cp >= 0x4e00 && cp <= 0x9fff) ||
      (cp >= 0x3400 && cp <= 0x4dbf) ||
      (cp >= 0xf900 && cp <= 0xfaff)
    ) {
      return true
    }
  }
  return false
}

const 打包二元 = (前: number, 後: number): number => 前 * 0x10000 + 後
const 打包三元 = (a: number, b: number, c: number): number => a * 0x100000000 + b * 0x10000 + c

function 對齊64(值: number): number {
  return Math.floor((值 + 63) / 64) * 64
}

export class 用户語言模型 {
  private 一元 = new Map<number, number>()
  private 一元總 = 0
  private 二元 = new Map<number, number>()
  private 二元總 = new Map<number, number>()
  private 三元 = new Map<number, number>()
  private 三元總 = new Map<number, number>()
  private 構建時間 = 0

  /** 記録一段已上屏文本；`上下文` 是同會話此前上屏文本（只取末兩字） */
  記録(文本: string, 上下文 = ''): boolean {
    if (!有漢字(文本)) return false
    const 上文字 = [...上下文].filter(字 => 可取(字.codePointAt(0) ?? 0))
    const 末 = 上文字.slice(Math.max(0, 上文字.length - 2))
    const 前二初 = 末.length === 2 ? (末[0]?.codePointAt(0) ?? CP_BOS) : CP_BOS
    const 前一初 = 末.length > 0 ? (末[末.length - 1]?.codePointAt(0) ?? CP_BOS) : CP_BOS

    let 前二 = 前二初
    let 前一 = 前一初
    let 記 = 0
    for (const 字 of 文本) {
      const cp = 字.codePointAt(0) ?? 0
      if (!可取(cp)) continue
      this.一元.set(cp, (this.一元.get(cp) ?? 0) + 1)
      this.一元總 += 1
      const 二鍵 = 打包二元(前一, cp)
      this.二元.set(二鍵, (this.二元.get(二鍵) ?? 0) + 1)
      this.二元總.set(前一, (this.二元總.get(前一) ?? 0) + 1)
      const 三鍵 = 打包三元(前二, 前一, cp)
      this.三元.set(三鍵, (this.三元.get(三鍵) ?? 0) + 1)
      const 三語境 = 打包二元(前二, 前一)
      this.三元總.set(三語境, (this.三元總.get(三語境) ?? 0) + 1)
      前二 = 前一
      前一 = cp
      記 += 1
    }
    if (記 === 0) return false
    this.收容量()
    return true
  }

  /** 用户模型給的 log 概率；語境没見過就返回 undefined，調用方保持默認分 */
  blendedLogp(
    基礎: number,
    前二: number,
    前一: number,
    目標: number,
    通用一元: number
  ): number | undefined {
    if (this.一元總 === 0) return undefined
    const 二語境總 = this.二元總.get(前一)
    if (二語境總 === undefined || 二語境總 === 0) return undefined
    const α = Math.min(α上限, 二語境總 / (二語境總 + 語境常數))
    if (α <= 0) return undefined
    const 通用 = Math.max(通用一元, 1e-300)
    const 一 = this.一元.get(目標) ?? 0
    const p一元 = (一 + 一元常數 * 通用) / (this.一元總 + 一元常數)
    const 二 = this.二元.get(打包二元(前一, 目標)) ?? 0
    const p二元 = (二 + 二元折扣 * p一元) / (二語境總 + 二元折扣)
    const 三語境 = 打包二元(前二, 前一)
    const 三語境總 = this.三元總.get(三語境) ?? 0
    const 三 = this.三元.get(打包三元(前二, 前一, 目標)) ?? 0
    const p三元 = (三 + 三元折扣 * p二元) / (三語境總 + 三元折扣)
    const 混合 = (1 - α) * Math.exp(基礎) + α * p三元
    return Math.log(Math.max(混合, 1e-300))
  }

  get 統計(): 用户統計 {
    return {
      一元: this.一元.size,
      二元: this.二元.size,
      三元: this.三元.size,
      總字數: this.一元總,
      詞表: this.詞表().length,
      字節: 0,
      構建時間: this.構建時間,
    }
  }

  get 有數據(): boolean {
    return this.一元總 > 0
  }

  /** 查詢條目：按次數降序，`關鍵詞` 匹配「前二前一字」拼出的串 */
  查詢(類别: 用户表類别, 關鍵詞 = '', limit = 100, offset = 0): { 總數: number; 條目: 用户條目[] } {
    const 全部: 用户條目[] = []
    if (類别 === 'char') {
      for (const [cp, 次數] of this.一元) {
        const 字 = String.fromCodePoint(cp)
        全部.push({ 類别, 鍵: `char:${字}`, 前二: '', 前一: '', 字, 次數, 總量: this.一元總 })
      }
    } else if (類别 === 'bigram') {
      for (const [鍵, 次數] of this.二元) {
        const 後 = 鍵 % 0x10000
        const 前 = (鍵 - 後) / 0x10000
        const 前字 = 前 === CP_BOS ? '' : String.fromCodePoint(前)
        const 字 = String.fromCodePoint(後)
        全部.push({
          類别,
          鍵: `bigram:${前字},${字}`,
          前二: '',
          前一: 前字,
          字,
          次數,
          總量: this.二元總.get(前) ?? 0,
        })
      }
    } else {
      for (const [鍵, 次數] of this.三元) {
        const 目標 = 鍵 % 0x10000
        const 中 = Math.floor(鍵 / 0x10000) % 0x10000
        const 前 = Math.floor(鍵 / 0x100000000)
        const 前二 = 前 === CP_BOS ? '' : String.fromCodePoint(前)
        const 前一 = 中 === CP_BOS ? '' : String.fromCodePoint(中)
        const 字 = String.fromCodePoint(目標)
        全部.push({
          類别,
          鍵: `trigram:${前二},${前一},${字}`,
          前二,
          前一,
          字,
          次數,
          總量: this.三元總.get(打包二元(前, 中)) ?? 0,
        })
      }
    }
    const 篩選 = 關鍵詞 ? 全部.filter(項 => `${項.前二}${項.前一}${項.字}`.includes(關鍵詞)) : 全部
    篩選.sort((a, b) => b.次數 - a.次數 || (a.鍵 < b.鍵 ? -1 : 1))
    return { 總數: 篩選.length, 條目: 篩選.slice(offset, offset + Math.min(limit, 1000)) }
  }

  /** 手動編緝一條：加、設、删，或整表清空 */
  編緝(請求: 編緝請求): void {
    if (請求.動作 === 'clear') {
      this.一元.clear()
      this.二元.clear()
      this.三元.clear()
      this.一元總 = 0
      this.二元總.clear()
      this.三元總.clear()
      return
    }
    const 字 = 請求.字.codePointAt(0)
    if (字 === undefined) return
    const 前二 = 請求.前二 ? (請求.前二.codePointAt(0) ?? CP_BOS) : CP_BOS
    const 前一 = 請求.前一 ? (請求.前一.codePointAt(0) ?? CP_BOS) : CP_BOS
    this.改計數(請求.類别, 前二, 前一, 字, 請求.動作, 請求.次數 ?? 1)
  }

  private 改計數(
    類别: 用户表類别,
    前二: number,
    前一: number,
    字: number,
    動作: 編緝動作,
    次數: number
  ): void {
    const 新值 = (舊: number): number => {
      if (動作 === 'delete') return 0
      if (動作 === 'set') return Math.max(0, 次數)
      return 舊 + Math.max(1, 次數)
    }
    if (類别 === 'char') {
      const 舊 = this.一元.get(字) ?? 0
      const 新 = 新值(舊)
      this.一元總 += 新 - 舊
      if (新 <= 0) this.一元.delete(字)
      else this.一元.set(字, 新)
      return
    }
    if (類别 === 'bigram') {
      const 鍵 = 打包二元(前一, 字)
      const 舊 = this.二元.get(鍵) ?? 0
      const 新 = 新值(舊)
      if (新 <= 0) this.二元.delete(鍵)
      else this.二元.set(鍵, 新)
      this.加總(this.二元總, 前一, 新 - 舊)
      return
    }
    const 鍵 = 打包三元(前二, 前一, 字)
    const 舊 = this.三元.get(鍵) ?? 0
    const 新 = 新值(舊)
    if (新 <= 0) this.三元.delete(鍵)
    else this.三元.set(鍵, 新)
    this.加總(this.三元總, 打包二元(前二, 前一), 新 - 舊)
  }

  private 加總(表: Map<number, number>, 鍵: number, 增量: number): void {
    const 舊 = 表.get(鍵) ?? 0
    const 新 = 舊 + 增量
    if (新 <= 0) 表.delete(鍵)
    else 表.set(鍵, 新)
  }

  private 收容量(): void {
    this.淘汰(this.一元, 一元上限)
    this.淘汰(this.二元, 二元上限)
    this.淘汰(this.三元, 三元上限)
  }

  private 淘汰(表: Map<number, number>, 上限: number): void {
    if (表.size <= 上限) return
    const 條目 = [...表.entries()].sort((a, b) => b[1] - a[1]).slice(0, 上限)
    表.clear()
    for (const [鍵, 值] of 條目) 表.set(鍵, 值)
  }

  private 詞表(): number[] {
    const 排行 = [...this.一元.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])
    const 詞 = [0, CP_BOS, CP_EOS]
    for (const [cp] of 排行) {
      if (詞.length >= 最大詞表) break
      詞.push(cp)
    }
    return 詞
  }

  /** 匯出成 `user.hng` 位元組流（計數容器，與 Hime 同格式） */
  匯出(): Uint8Array {
    const 詞表 = this.詞表()
    const cp轉id = new Map<number, number>()
    詞表.forEach((cp, id) => cp轉id.set(cp, id))

    const 二元行: { id: number; 緩衝: Uint8Array }[] = []
    const 二元引用 = new Uint32Array(詞表.length)
    let 二元冷長 = 0

    const 按前 = new Map<number, Map<number, number>>()
    for (const [鍵, 次數] of this.二元) {
      const 後 = 鍵 % 0x10000
      const 前 = (鍵 - 後) / 0x10000
      let 行 = 按前.get(前)
      if (!行) {
        行 = new Map()
        按前.set(前, 行)
      }
      行.set(後, 次數)
    }
    for (const [前, 行] of 按前) {
      const 前id = cp轉id.get(前)
      if (前id === undefined) continue
      const 條目 = [...行.entries()]
        .map(([cp, 次]) => [cp轉id.get(cp), 次] as const)
        .filter(x => x[0] !== undefined)
      if (條目.length === 0) continue
      條目.sort((a, b) => (a[0] as number) - (b[0] as number))
      const 緩衝 = 寫計數行(條目 as [number, number][], this.二元總.get(前) ?? 0)
      二元引用[前id] = 二元冷長 + 1
      二元行.push({ id: 前id, 緩衝 })
      二元冷長 += 緩衝.length
    }
    const 二元冷 = new Uint8Array(二元冷長)
    let 位移 = 0
    for (const 行 of 二元行) {
      二元冷.set(行.緩衝, 位移)
      位移 += 行.緩衝.length
    }

    // 三元：按 (prev1, prev2) 排序后逐桶写入
    const 三元條目: { 前二: number; 前一: number; 目標: number; 次數: number }[] = []
    for (const [鍵, 次數] of this.三元) {
      const 目標 = 鍵 % 0x10000
      const 中 = Math.floor(鍵 / 0x10000) % 0x10000
      const 前 = Math.floor(鍵 / 0x100000000)
      if (!cp轉id.has(前) || !cp轉id.has(中) || !cp轉id.has(目標)) continue
      三元條目.push({ 前二: 前, 前一: 中, 目標, 次數 })
    }
    三元條目.sort((a, b) => a.前一 - b.前一 || a.前二 - b.前二)

    const 三元行: Uint8Array[] = []
    const 三元鍵: number[] = []
    const 三元引用: number[] = []
    const 組起 = new Map<number, number>()
    let 三元冷長 = 0

    let i = 0
    while (i < 三元條目.length) {
      const 前一 = (三元條目[i] as { 前一: number }).前一
      組起.set(前一, 三元鍵.length)
      while (i < 三元條目.length && (三元條目[i] as { 前一: number }).前一 === 前一) {
        const 前二 = (三元條目[i] as { 前二: number }).前二
        const 組: [number, number][] = []
        while (
          i < 三元條目.length &&
          (三元條目[i] as { 前一: number }).前一 === 前一 &&
          (三元條目[i] as { 前二: number }).前二 === 前二
        ) {
          const 項 = 三元條目[i] as { 目標: number; 次數: number }
          組.push([cp轉id.get(項.目標) as number, 項.次數])
          i += 1
        }
        三元鍵.push(cp轉id.get(前二) as number)
        const 行 = 寫計數行(組, this.三元總.get(打包二元(前二, 前一)) ?? 0)
        三元引用.push(三元冷長 + 1)
        三元行.push(行)
        三元冷長 += 行.length
      }
    }

    const 目録 = new Uint32Array(詞表.length + 1)
    let 游 = 0
    for (let b = 0; b <= 詞表.length; b++) {
      const 起 = 組起.get(b)
      if (起 !== undefined) 游 = 起
      目録[b] = 游
    }

    const 三元冷 = new Uint8Array(三元冷長)
    位移 = 0
    for (const 行 of 三元行) {
      三元冷.set(行, 位移)
      位移 += 行.length
    }

    const cpmap長 = 0x10000 * 2
    const uni長 = 詞表.length * 2
    const biIndex長 = 詞表.length * 4
    const triDir長 = (詞表.length + 1) * 4
    const hot = 3
    const hotTri長 = hot * hot * 4
    const meta = JSON.stringify({
      'hime-kind': 'user-ngram',
      format: 'HFNGMF v1',
      storage: 'counts',
      built_unixtime: Math.floor(Date.now() / 1000),
      unigrams: this.一元.size,
      bigrams: this.二元.size,
      trigrams: this.三元.size,
      vocab: 詞表.length,
      unigram_total: this.一元總,
    })
    const meta字節 = new TextEncoder().encode(meta)
    const meta填充 = 對齊64(meta字節.length)

    const 段長 = [
      cpmap長,
      uni長,
      biIndex長,
      triDir長,
      hotTri長,
      0,
      0,
      二元冷長,
      三元鍵.length * 2,
      三元引用.length * 4,
      三元冷長,
      meta填充,
      詞表.length * 4,
    ]
    const 段: number[] = []
    let 游標 = 256
    for (let i = 0; i < 13; i++) {
      段[i] = 游標
      游標 = 對齊64(游標 + (段長[i] as number))
    }
    const 文件長 = 游標
    const 輸出 = new Uint8Array(文件長)
    const 視圖 = new DataView(輸出.buffer)
    const magic = 'HFNGMF01'
    for (let i = 0; i < 8; i++) 輸出[i] = magic.charCodeAt(i)
    視圖.setUint32(8, 1, true)
    視圖.setUint32(12, 256, true)
    視圖.setBigUint64(16, BigInt(文件長), true)
    視圖.setUint32(24, 64, true)
    視圖.setUint32(32, 詞表.length, true)
    視圖.setUint32(36, hot, true)
    視圖.setUint32(40, 二元行.length, true)
    視圖.setUint32(44, 三元鍵.length, true)
    輸出[48] = 3
    輸出[49] = 16
    輸出[50] = 0
    輸出[51] = 0
    視圖.setUint16(52, 1, true)
    視圖.setUint16(54, 2, true)
    for (let i = 0; i < 13; i++) 視圖.setBigUint64(56 + 8 * i, BigInt(段[i] as number), true)
    視圖.setBigUint64(160, BigInt(段[6] as number), true)
    視圖.setBigUint64(168, BigInt(meta字節.length), true)
    視圖.setUint32(192, 0, true)
    for (let i = 0; i < 9; i++) 輸出[232 + i] = 'hime-user'.charCodeAt(i)

    const cpmap = new Uint16Array(輸出.buffer, 段[0] as number, 0x10000)
    cpmap.fill(0xffff)
    for (let id = 1; id < 詞表.length; id++) {
      const cp = 詞表[id] as number
      if (cp < 0x10000) cpmap[cp] = id
    }
    for (let id = 0; id < 詞表.length; id++) {
      const cp = 詞表[id] as number
      const 次 = cp === 0 ? 0 : (this.一元.get(cp) ?? 0)
      視圖.setUint16((段[1] as number) + id * 2, 次 === 0 ? 0 : 數值轉bf16(次), true)
      視圖.setUint32((段[12] as number) + id * 4, cp, true)
    }
    for (let id = 0; id < 詞表.length; id++)
      視圖.setUint32((段[2] as number) + id * 4, 二元引用[id] as number, true)
    for (let b = 0; b <= 詞表.length; b++)
      視圖.setUint32((段[3] as number) + b * 4, 目録[b] as number, true)
    輸出.set(二元冷, 段[7] as number)
    for (let i = 0; i < 三元鍵.length; i++) {
      視圖.setUint16((段[8] as number) + i * 2, 三元鍵[i] as number, true)
      視圖.setUint32((段[9] as number) + i * 4, 三元引用[i] as number, true)
    }
    輸出.set(三元冷, 段[10] as number)
    輸出.set(meta字節, 段[11] as number)
    return 輸出
  }

  /** 讀回 `user.hng` */
  static 讀取(數據: Uint8Array): 用户語言模型 {
    const 視圖 = new DataView(數據.buffer, 數據.byteOffset, 數據.byteLength)
    if (數據.byteLength < 256 || new TextDecoder().decode(數據.subarray(0, 8)) !== 'HFNGMF01') {
      throw new Error('不是 HFNGMF v1 文件')
    }
    const 段: number[] = []
    for (let i = 0; i < 13; i++) 段[i] = Number(視圖.getBigUint64(56 + 8 * i, true))
    const 詞表數 = 視圖.getUint32(32, true)
    const meta長 = Number(視圖.getBigUint64(168, true))
    const meta =
      meta長 > 0
        ? new TextDecoder().decode(數據.subarray(段[11] as number, (段[11] as number) + meta長))
        : ''
    if (!meta.includes(用户模型標記)) throw new Error('不是用户模型（meta 缺少 hime-kind）')

    const 模型 = new 用户語言模型()
    const id轉cp = (id: number): number => 視圖.getUint32((段[12] as number) + id * 4, true)
    const 讀計數 = (位: number): number => {
      const 緩衝 = new DataView(new ArrayBuffer(4))
      緩衝.setUint32(0, 位 << 16)
      return Math.round(緩衝.getFloat32(0))
    }
    const 讀行 = (基址: number, ref: number): { 後繼: [number, number][]; 總量: number } | null => {
      if (ref === 0) return null
      const 起 = 基址 + ref - 1
      const 首 = 數據[起] ?? 0
      const n = (首 & 0x80) !== 0 ? 視圖.getUint16(起 + 6, true) : 首 & 0x7f
      if (n === 0) return null
      const 總量 = 讀計數(視圖.getUint16(起 + 2, true))
      const ids起 = 起 + 8
      const 碼起 = ids起 + n * 2
      const 後繼: [number, number][] = []
      for (let i = 0; i < n; i++) {
        const id = 視圖.getUint16(ids起 + i * 2, true)
        const 值 = 讀計數(視圖.getUint16(碼起 + i * 2, true))
        if (值 > 0) 後繼.push([id, 值])
      }
      return { 後繼, 總量 }
    }

    for (let id = 1; id < 詞表數; id++) {
      const cp = id轉cp(id)
      const 次 = 讀計數(視圖.getUint16((段[1] as number) + id * 2, true))
      if (cp === CP_BOS || cp === CP_EOS || cp === 0) continue
      if (次 > 0) {
        模型.一元.set(cp, 次)
        模型.一元總 += 次
      }
    }
    for (let id = 1; id < 詞表數; id++) {
      const prev = id轉cp(id)
      const ref = 視圖.getUint32((段[2] as number) + id * 4, true)
      const 行 = 讀行(段[7] as number, ref)
      if (!行) continue
      for (const [目標id, 次] of 行.後繼) {
        const 目標 = id轉cp(目標id)
        模型.二元.set(打包二元(prev, 目標), 次)
      }
      模型.二元總.set(prev, 行.總量)
    }
    // 三元按目录逐桶读
    for (let b = 0; b < 詞表數; b++) {
      const 低 = 視圖.getUint32((段[3] as number) + b * 4, true)
      const 高 = 視圖.getUint32((段[3] as number) + (b + 1) * 4, true)
      const 前一 = id轉cp(b)
      for (let i = 低; i < 高; i++) {
        const 前二 = id轉cp(視圖.getUint16((段[8] as number) + i * 2, true))
        const ref = 視圖.getUint32((段[9] as number) + i * 4, true)
        const 行 = 讀行(段[10] as number, ref)
        if (!行) continue
        for (const [目標id, 次] of 行.後繼) {
          const 目標 = id轉cp(目標id)
          模型.三元.set(打包三元(前二, 前一, 目標), 次)
        }
        模型.三元總.set(打包二元(前二, 前一), 行.總量)
      }
    }
    模型.構建時間 = Number(視圖.getBigUint64(224, true)) || 0
    return 模型
  }
}

/** 計數行：`code_bits = 16`，λ 欄放語境總量，後繼存 bf16 計數 */
function 寫計數行(後繼: [number, number][], 總量: number): Uint8Array {
  const n = 後繼.length
  const 緩衝 = new Uint8Array(8 + n * 4)
  const 視圖 = new DataView(緩衝.buffer)
  緩衝[0] = n > 0x7f ? 0x80 : n
  緩衝[1] = 0
  視圖.setUint16(2, 數值轉bf16(Math.max(總量, 1)), true)
  視圖.setUint16(4, 0, true)
  視圖.setUint16(6, n > 0x7f ? n : 0, true)
  for (let i = 0; i < n; i++) {
    視圖.setUint16(8 + i * 2, 後繼[i]?.[0] ?? 0, true)
    視圖.setUint16(8 + n * 2 + i * 2, 數值轉bf16(Math.max(後繼[i]?.[1] ?? 1, 1)), true)
  }
  return 緩衝
}
