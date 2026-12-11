/**
 * 整句 beam 解碼（移植自 Hime `sentence/decoder.rs`）
 *
 * 鍵流沿詞圖逐位擴展，每個位置先按文本去重（同一文本的概率質量按 log-sum-exp
 * 合併，代表按「名次更小 → 分數更高 → 邊更少」擇定），再按碼長對應的 beam 寬截斷，
 * 然後才往外擴展。候選一律補 EOS 轉移打分後排序；整段命中一條詞圖邊時保持詞庫序，
 * 默認模型不重排它。
 */

import { CP_EOS, 整句語言模型 } from './hfngmf'
import type { 整句詞圖, 詞圖邊 } from './lexicon'

/** beam 寬：每個位置最多留幾條路徑 */
const 位置滿寬 = 200
const 長輸入門檻 = 12
const 長輸入寬 = 48
/** 返回候選上限；頁面「候選外」與引擎統計必須共用這一個數，不能各寫一套 */
export const 候選上限 = 20
/** 鍵流硬上限（關閉自動上屏時可手打整句） */
const 手動上限 = 256
/** 每個字的發射奬勵，讓覆蓋整句勝過只解一半 */
const 發射奬勵 = 2.0
/** 整段就是某字的「最優單字」邊時額外加分 */
const 最優單字奬勵 = 5.0
/** 非首名次的輕罰（乘以 ln 名次） */
const 名次罰 = 0.03
/** 桶内鬆散狀態超過這個數就先聚合，避免擴展階段爆量 */
const 擴展聚合門檻 = 128
/** 閉合邊界的份額門檻（自動上屏用） */
const 閉合份額門檻 = 0.99999
const 低置信門檻 = 0.995

export interface 整句候選 {
  文本: string
  分段: string
  分數: number
  置信: number
  最大名次: number
  邊數: number
  /** 每條邊的 (已消費原始碼長, 該邊輸出的文本)，按碼長升序——自動上屏要按它切前綴 */
  邊界: [number, string][]
}

export interface 前綴證據 {
  文本: string
  原始長度: number
  份額: number
  邊界份額: number
  邊界閉合: boolean
  字數: number
}

export interface 早期證據 {
  prefixes: 前綴證據[]
  mergedIncompleteTail: boolean
  neutralLowConfidence: boolean
  confidenceTruncated: boolean
}

export interface 解碼結果 {
  候選: 整句候選[]
  證據: 早期證據
}

interface 狀態 {
  分數: number
  質量: number
  文本: string
  前二: number
  前一: number
  最大名次: number
  父: number
  原始長度: number
  邊數: number
}

interface 桶 {
  項: number[]
  已聚合: boolean
  已截斷: boolean
}

interface 完成項 {
  分數: number
  置信: number
  文本: string
  最大名次: number
  邊數: number
  分段: string
  分段路徑: boolean
  狀態: number
}

function logsumexp(左: number, 右: number): number {
  const 大 = Math.max(左, 右)
  if (大 === -Infinity) return -Infinity
  return 大 + Math.log(Math.exp(左 - 大) + Math.exp(右 - 大))
}

function 位置寬(原始長: number): number {
  return 原始長 > 長輸入門檻 ? 長輸入寬 : 位置滿寬
}

/** 解析邊後的選名次記號：`;`=2、`'`=3、`0`=10、數字=該名次 */
export function 解析記號(原文: string, 碼結束: number): [number, number] {
  if (碼結束 >= 原文.length) return [0, 碼結束]
  const 記 = 原文[碼結束]
  if (記 === ';') return [2, 碼結束 + 1]
  if (記 === "'") return [3, 碼結束 + 1]
  if (記 !== undefined && 記 >= '0' && 記 <= '9') {
    let 末 = 碼結束
    while (末 < 原文.length) {
      const c = 原文[末] as string
      if (c < '0' || c > '9') break
      末 += 1
    }
    const 片段 = 原文.slice(碼結束, 末)
    if (片段 === '0') return [10, 末]
    const 值 = Number.parseInt(片段, 10)
    return [Number.isFinite(值) ? 值 : 0, 末]
  }
  return [0, 碼結束]
}

/** 該位置上可用哪些邊：顯式名次只取那條；整段單邊可用全部；否則只取名次 1（+ 單字同碼） */
export function 可用邊(
  邊組: 詞圖邊[],
  選名次: number,
  整段單邊: boolean,
  允許單字重碼: boolean
): 詞圖邊[] {
  if (選名次 > 0) return 邊組.filter(邊 => 邊.名次 === 選名次)
  if (整段單邊) return 邊組
  if (允許單字重碼) return 邊組.filter(邊 => 邊.名次 === 1 || [...邊.文本].length === 1)
  return 邊組.filter(邊 => 邊.名次 === 1)
}

export function 有字母(原文: string): boolean {
  for (let i = 0; i < 原文.length; i++) {
    const c = 原文.charCodeAt(i)
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) return true
  }
  return false
}

/** 只留整句編碼能含的字元：字母、`;`、`'`、數字；空格與製表符丢掉 */
export function 規範化(碼: string): string | null {
  let 結果 = ''
  for (const 字 of 碼) {
    const v = 字.codePointAt(0) ?? 0
    if (v === 0x20 || v === 0x09) continue
    const 許可 =
      (v >= 0x41 && v <= 0x5a) ||
      (v >= 0x61 && v <= 0x7a) ||
      v === 0x3b ||
      v === 0x27 ||
      (v >= 0x30 && v <= 0x39)
    if (!許可) return null
    結果 += 字
  }
  return 結果
}

/** LM 查表缓存的打包基数：码点上限 0x10FFFF，三次方仍在 2^53 内 */
const 三元基數 = 0x110000

export class 整句解碼器 {
  private 模型: 整句語言模型
  private 圖: 整句詞圖
  private 狀態: 狀態[] = []
  /** 同一輪解碼内，同一組 (前二, 前一, 目標) 的 logp 只查一次模型。
      beam 裏大量狀態共享歷史前綴，這是逐鍵延遲熱路徑上最貴的重複工作。 */
  private 對數緩存 = new Map<number, number>()
  /** 完成項評估同理：末桶與未完成碼尾會重複評估同一狀態 */
  private 評估緩存 = new Map<number, 完成項>()

  constructor(模型: 整句語言模型, 詞圖: 整句詞圖) {
    this.模型 = 模型
    this.圖 = 詞圖
  }

  /** 詞圖（自動上屏要判斷未完成碼尾） */
  get 詞圖(): 整句詞圖 {
    return this.圖
  }

  /** 解碼成整句候選，按詞庫序（整段命中）與分數（拼出來的整句）排 */
  解碼(碼: string, 上下文 = '', 允許單字重碼 = true, 需要證據 = true): 整句候選[] {
    return this.解碼含證據(碼, 上下文, 允許單字重碼, 需要證據).候選
  }

  /**
   * 解碼並附帶自動上屏所需的後驗證據
   *
   * `需要證據 = false` 時跳過前綴證據的統計——句準率只要候選與名次，
   * 這部分在 12 萬字碼表上約佔解碼時間的一成。
   */
  解碼含證據(碼: string, 上下文 = '', 允許單字重碼 = true, 需要證據 = true): 解碼結果 {
    const 空: 解碼結果 = {
      候選: [],
      證據: {
        prefixes: [],
        mergedIncompleteTail: false,
        neutralLowConfidence: false,
        confidenceTruncated: false,
      },
    }
    const 原文 = 規範化(碼)
    if (原文 === null || 原文.length === 0 || !有字母(原文) || 原文.length > 手動上限) return 空
    const 長 = 原文.length

    this.狀態 = []
    this.對數緩存.clear()
    this.評估緩存.clear()
    const 桶組 = this.建桶(原文, 允許單字重碼, 上下文)
    const { 完成, 池已截斷 } = this.輸出(原文, 桶組, 長, 允許單字重碼)
    const 證據 = 需要證據
      ? this.建證據(原文, 桶組, 完成, 池已截斷)
      : {
          prefixes: [],
          mergedIncompleteTail: false,
          neutralLowConfidence: false,
          confidenceTruncated: false,
        }
    return {
      候選: 完成.map(項 => ({
        文本: 項.文本,
        分段: 項.分段,
        分數: 項.分數,
        置信: 項.置信,
        最大名次: 項.最大名次,
        邊數: 項.邊數,
        邊界: this.取邊界(項.狀態),
      })),
      證據,
    }
  }

  // ---- 内部 ----

  /** 带缓存的三元 logp；数值与 模型.logp 逐位一致 */
  private 取logp(前二: number, 前一: number, 目標: number): number {
    const 鍵 = (前二 * 三元基數 + 前一) * 三元基數 + 目標
    const 舊 = this.對數緩存.get(鍵)
    if (舊 !== undefined) return 舊
    const 值 = this.模型.logp(前二, 前一, 目標)
    this.對數緩存.set(鍵, 值)
    return 值
  }

  private 取狀態(序: number): 狀態 {
    return this.狀態[序] as 狀態
  }

  private 優於同文本(甲: 狀態, 乙: 狀態): boolean {
    if (甲.最大名次 !== 乙.最大名次) return 甲.最大名次 < 乙.最大名次
    if (甲.分數 !== 乙.分數) return 甲.分數 > 乙.分數
    return 甲.邊數 < 乙.邊數
  }

  private 新狀態(
    分數: number,
    質量: number,
    文本: string,
    前二: number,
    前一: number,
    最大名次: number,
    父: number,
    原始長度: number,
    邊數: number
  ): number {
    this.狀態.push({ 分數, 質量, 文本, 前二, 前一, 最大名次, 父, 原始長度, 邊數 })
    return this.狀態.length - 1
  }

  /* 分數排序的比較器做成常量：每解碼一句要排幾十次、每次幾百項，
     原先每處 `分數優先.bind(this)` 都新造一個閉包與一層函數調用。 */
  private 比較 = (甲: number, 乙: number): number => {
    const a = this.取狀態(甲)
    const b = this.取狀態(乙)
    if (a.分數 === b.分數) {
      if (a.最大名次 !== b.最大名次) return a.最大名次 - b.最大名次
      return a.文本 < b.文本 ? -1 : a.文本 > b.文本 ? 1 : 0
    }
    return b.分數 - a.分數
  }

  private 聚合(桶: 桶): void {
    if (桶.已聚合) return
    /* 一個 Map 同時記質量與代表狀態：原先開質量、最佳兩個 Map，
       每輪每桶多一次哈希與一次數組查找。插入序仍是首次出現序。 */
    const 記録 = new Map<string, { 質量: number; 代表: number }>()
    for (const 序 of 桶.項) {
      const 項 = this.取狀態(序)
      const 既有 = 記録.get(項.文本)
      if (既有) {
        既有.質量 = logsumexp(既有.質量, 項.質量)
        if (this.優於同文本(項, this.取狀態(既有.代表))) 既有.代表 = 序
      } else {
        記録.set(項.文本, { 質量: 項.質量, 代表: 序 })
      }
    }
    const 合併: number[] = []
    for (const 條目 of 記録.values()) {
      this.取狀態(條目.代表).質量 = 條目.質量
      合併.push(條目.代表)
    }
    桶.項 = 合併
    桶.已聚合 = true
  }

  /**
   * 取前 limit 個狀態（按比較器升序，同分同文本按原順序）
   *
   * 超限時用固定大小最大堆：堆頂是當前最差項，新項更好才換入。
   * 實測桶尺寸 p50≈192、limit=48（長句），全排 ~16µs/次、堆 ~3µs/次；
   * limit=200 時桶很少超，仍走直排更快。
   */
  private 取前N(項列: number[], limit: number): number[] {
    const 位 = 項列.map((_, i) => i)
    if (位.length > limit) {
      const 較差 = (甲: number, 乙: number): boolean => {
        const c = this.比較(項列[甲] as number, 項列[乙] as number)
        return c > 0 || (c === 0 && 甲 > 乙)
      }
      const 堆: number[] = []
      const 上浮 = (起: number): void => {
        let 子 = 起
        while (子 > 0) {
          const 父 = (子 - 1) >> 1
          if (!較差(堆[子] as number, 堆[父] as number)) break
          const 暫 = 堆[子] as number
          堆[子] = 堆[父] as number
          堆[父] = 暫
          子 = 父
        }
      }
      const 下沉 = (起: number): void => {
        let 父 = 起
        for (;;) {
          const 左 = 父 * 2 + 1
          const 右 = 左 + 1
          let 最 = 父
          if (左 < 堆.length && 較差(堆[左] as number, 堆[最] as number)) 最 = 左
          if (右 < 堆.length && 較差(堆[右] as number, 堆[最] as number)) 最 = 右
          if (最 === 父) break
          const 暫 = 堆[父] as number
          堆[父] = 堆[最] as number
          堆[最] = 暫
          父 = 最
        }
      }
      for (const i of 位) {
        if (堆.length < limit) {
          堆.push(i)
          上浮(堆.length - 1)
        } else if (較差(堆[0] as number, i)) {
          堆[0] = i
          下沉(0)
        }
      }
      位.length = 0
      for (const i of 堆) 位.push(i)
    }
    位.sort((甲, 乙) => this.比較(項列[甲] as number, 項列[乙] as number) || 甲 - 乙)
    if (位.length > limit) 位.length = limit
    return 位.map(i => 項列[i] as number)
  }

  /** 聚合 + 截斷到 limit，返回新的凍結桶（已排序） */
  private 去重(桶: 桶, limit: number): 桶 {
    const 超限 = 桶.項.length > limit
    const 項 = this.取前N(桶.項, limit)
    if (桶.已聚合) {
      return { 項, 已聚合: true, 已截斷: 桶.已截斷 || 超限 }
    }

    const 輸出: 桶 = { 項, 已聚合: false, 已截斷: 桶.已截斷 || 超限 }
    this.聚合(輸出)
    輸出.項 = this.取前N(輸出.項, limit)
    return 輸出
  }

  private 追加(桶: 桶, 序: number): void {
    if (桶.已聚合) {
      const 項 = this.取狀態(序)
      const 位 = 桶.項.findIndex(既有 => this.取狀態(既有).文本 === 項.文本)
      if (位 >= 0) {
        const 既有 = this.取狀態(桶.項[位] as number)
        const 合併 = logsumexp(既有.質量, 項.質量)
        if (this.優於同文本(項, 既有)) {
          項.質量 = 合併
          桶.項[位] = 序
        } else {
          既有.質量 = 合併
        }
      } else {
        桶.項.push(序)
      }
      return
    }
    桶.項.push(序)
    if (桶.項.length >= 擴展聚合門檻) this.聚合(桶)
  }

  private 建桶(原文: string, 允許單字重碼: boolean, 上下文: string): 桶[] {
    const 長 = 原文.length
    const 桶組: 桶[] = Array.from({ length: 長 + 1 }, () => ({
      項: [],
      已聚合: false,
      已截斷: false,
    }))

    let 前二 = 0x0002
    let 前一 = 0x0002
    const 上下文字 = [...上下文]
    for (let i = Math.max(0, 上下文字.length - 2); i < 上下文字.length; i++) {
      前二 = 前一
      前一 = (上下文字[i] as string).codePointAt(0) ?? 0x0002
    }
    const 根 = this.新狀態(0, 0, '', 前二, 前一, 1, -1, 0, 0)
    桶組[0]?.項.push(根)

    this.擴展(原文, 桶組, 長, 允許單字重碼)
    return 桶組
  }

  private 擴展(原文: string, 桶組: 桶[], 長: number, 允許單字重碼: boolean): void {
    for (let 位置 = 0; 位置 < 長; 位置++) {
      const 當前 = 桶組[位置]
      if (!當前) continue
      const 凍結 = this.去重(當前, 位置寬(位置))
      桶組[位置] = 凍結
      const 狀態列 = 凍結.項
      if (狀態列.length === 0) continue

      for (const 碼長 of this.圖.碼長集合()) {
        const 結束 = 位置 + 碼長
        if (結束 > 長) continue
        const [名次, 消費末] = 解析記號(原文, 結束)
        if (消費末 > 長) continue
        if (長 > 1 && 消費末 - 位置 < 2) continue
        const 碼 = 原文.slice(位置, 結束)
        const 邊組 = this.圖.取邊(碼)
        if (!邊組) continue
        const 整段單邊 = 位置 === 0 && 消費末 === 長
        const 選中 = 可用邊(邊組, 名次, 整段單邊, 允許單字重碼)
        if (選中.length === 0) continue

        for (const 序 of 狀態列) {
          for (const 邊 of 選中) {
            const 子 = this.跟隨(序, 邊, 名次, 整段單邊, 消費末)
            const 目標 = 桶組[消費末]
            if (目標) this.追加(目標, 子)
          }
        }
      }
    }
  }

  private 跟隨(序: number, 邊: 詞圖邊, 選名次: number, 整段單邊: boolean, 消費末: number): number {
    const 父 = this.取狀態(序)
    let 分數 = 父.分數
    let 前二 = 父.前二
    let 前一 = 父.前一
    let 字數 = 0

    /* 手動按碼點遍歷：for...of 每條邊都新建迭代器，而這段在 beam 裏執行數萬次。
       BMP 直接 charCodeAt，遇到代理對才用 codePointAt 並跳一個碼元，與 for...of 等價。 */
    const 文本 = 邊.文本
    for (let i = 0; i < 文本.length; i++) {
      let 目標 = 文本.charCodeAt(i) as number
      if (目標 >= 0xd800 && 目標 <= 0xdbff && i + 1 < 文本.length) {
        目標 = 文本.codePointAt(i) ?? 目標
        i += 1
      }
      分數 += this.取logp(前二, 前一, 目標)
      分數 += 發射奬勵
      前二 = 前一
      前一 = 目標
      字數 += 1
    }
    if (選名次 === 0) 分數 -= 名次罰 * Math.log(邊.名次)

    let 質量增量 = 分數 - 父.分數
    if (整段單邊 && 選名次 === 0 && 邊.最優單字 && 字數 === 1) {
      分數 += 最優單字奬勵
      質量增量 = 分數 - 最優單字奬勵 - 父.分數
    }
    return this.新狀態(
      分數,
      父.質量 + 質量增量,
      父.文本 === '' ? 邊.文本 : `${父.文本}${邊.文本}`,
      前二,
      前一,
      Math.max(父.最大名次, 邊.名次),
      序,
      消費末,
      父.邊數 + 1
    )
  }

  private 評估(序: number): 完成項 {
    const 舊 = this.評估緩存.get(序)
    if (舊 !== undefined) return 舊
    const 項 = this.取狀態(序)
    const 結束 = this.取logp(項.前二, 項.前一, CP_EOS)
    const 父 = 項.父 >= 0 ? this.取狀態(項.父) : null
    const 結果: 完成項 = {
      分數: 項.分數 + 結束,
      置信: 項.質量 + 結束,
      文本: 項.文本,
      最大名次: Math.max(項.最大名次, 1),
      邊數: 項.邊數,
      分段: '',
      分段路徑: 父 !== null && 父.原始長度 > 0,
      狀態: 序,
    }
    this.評估緩存.set(序, 結果)
    return 結果
  }

  private 輸出(
    原文: string,
    桶組: 桶[],
    長: number,
    允許單字重碼: boolean
  ): { 完成: 完成項[]; 池已截斷: boolean } {
    const 末桶 = 桶組[長] ?? { 項: [], 已聚合: false, 已截斷: false }
    const 凍結 = this.去重(末桶, 位置寬(長))
    const 池已截斷 = 凍結.已截斷

    const 全部: 完成項[] = []
    for (const 序 of 凍結.項) {
      /* 評估結果按狀態緩存，這裏要寫分段就先複製，别把緩存里的對象改掉 */
      const 項 = { ...(this.評估(序) as 完成項) }
      項.分段 = this.取分段(序, 原文)
      全部.push(項)
    }

    let 結果 = 全部
    if (允許單字重碼) {
      const 詞庫: 完成項[] = []
      const 生成: 完成項[] = []
      for (const 項 of 全部) (項.分段路徑 ? 生成 : 詞庫).push(項)
      詞庫.sort((a, b) => this.名次優先(a, b))
      生成.sort((a, b) => this.分數優先完成(a, b))
      結果 = [...詞庫, ...生成].slice(0, 候選上限)
    } else if (全部.length > 候選上限) {
      結果 = [...全部].sort((a, b) => this.名次優先(a, b)).slice(0, 候選上限)
    } else {
      結果 = [...全部].sort((a, b) => this.名次優先(a, b))
    }
    return { 完成: 結果, 池已截斷 }
  }

  private 名次優先(a: 完成項, b: 完成項): number {
    if (a.最大名次 !== b.最大名次) return a.最大名次 - b.最大名次
    if (a.分數 === b.分數) return a.文本 < b.文本 ? -1 : a.文本 > b.文本 ? 1 : 0
    return b.分數 - a.分數
  }

  private 分數優先完成(a: 完成項, b: 完成項): number {
    if (a.分數 === b.分數) {
      if (a.最大名次 !== b.最大名次) return a.最大名次 - b.最大名次
      return a.文本 < b.文本 ? -1 : a.文本 > b.文本 ? 1 : 0
    }
    return b.分數 - a.分數
  }

  /** 路徑上的每條邊：(累計原始碼長, 該邊文本)，按碼長升序 */
  private 取邊界(序: number): [number, string][] {
    const 反向: [number, string][] = []
    let 當前 = 序
    while (當前 >= 0) {
      const 項 = this.取狀態(當前)
      if (項.原始長度 === 0) break
      反向.push([項.原始長度, 項.文本.slice(項.父 >= 0 ? this.取狀態(項.父).文本.length : 0)])
      當前 = 項.父
    }
    return 反向.reverse()
  }

  private 取分段(序: number, 原文: string): string {
    const 結束列: number[] = []
    let 當前 = 序
    while (當前 >= 0) {
      const 項 = this.取狀態(當前)
      if (項.原始長度 === 0) break
      結束列.push(項.原始長度)
      當前 = 項.父
    }
    const 片段: string[] = []
    let 起 = 0
    for (let i = 結束列.length - 1; i >= 0; i--) {
      const 末 = 結束列[i] as number
      片段.push(原文.slice(起, 末))
      起 = 末
    }
    return 片段.join(' ')
  }

  // ---- 早期上屏證據 ----

  private 建證據(原文: string, 桶組: 桶[], 可見: 完成項[], 池已截斷: boolean): 早期證據 {
    const 池: 完成項[] = 可見.filter(項 => 項.文本 !== '').map(項 => ({ ...項 }))
    let 合併未完成尾 = false
    let 已截斷 = 池已截斷

    const 最大尾長 = Math.min(this.圖.最大碼長 - 1, 原文.length - 1)
    for (let 尾長 = 1; 尾長 <= 最大尾長; 尾長++) {
      const 消費 = 原文.length - 尾長
      if (!this.是未完成碼尾(原文.slice(消費))) continue
      const 桶 = 桶組[消費]
      if (!桶) continue
      const 部分 = this.去重(桶, 位置寬(消費))
      let 加入 = false
      for (const 序 of 部分.項) {
        if (this.取狀態(序).文本 === '') continue
        池.push(this.評估(序))
        加入 = true
      }
      if (加入) {
        合併未完成尾 = true
        if (部分.已截斷) 已截斷 = true
      }
    }

    return {
      prefixes: this.建前綴證據(池),
      mergedIncompleteTail: 合併未完成尾,
      neutralLowConfidence: this.有低置信代(可見),
      confidenceTruncated: 已截斷,
    }
  }

  private 是未完成碼尾(尾: string): boolean {
    if (!尾 || !有字母(尾)) return false
    if (!this.圖.是前綴(尾)) return false
    return 尾.length < 2 || this.圖.取邊(尾) === undefined
  }

  private 建前綴證據(池: 完成項[]): 前綴證據[] {
    if (池.length === 0) return []
    let 最大 = 池[0]?.置信 ?? 0
    for (const 項 of 池) if (項.置信 > 最大) 最大 = 項.置信
    const 權重 = 池.map(項 => Math.exp(項.置信 - 最大))
    let 總計 = 0
    for (const w of 權重) 總計 += w
    if (總計 <= 0) return []

    const 條目: { 文本: string; 原始長度: number; 權重: number; 字數: number }[] = []
    const 索引 = new Map<string, number>()
    const 邊界質量 = new Map<number, number>()

    for (let i = 0; i < 池.length; i++) {
      const w = 權重[i] as number
      let 節點 = (池[i] as 完成項).狀態
      while (節點 >= 0) {
        const 項 = this.取狀態(節點)
        if (項.文本 !== '') {
          const 鍵 = `${項.原始長度}\u0001${項.文本}`
          const 既有 = 索引.get(鍵)
          if (既有 !== undefined) {
            const 目標 = 條目[既有]
            if (目標) 目標.權重 += w
          } else {
            索引.set(鍵, 條目.length)
            條目.push({ 文本: 項.文本, 原始長度: 項.原始長度, 權重: w, 字數: [...項.文本].length })
          }
          邊界質量.set(項.原始長度, (邊界質量.get(項.原始長度) ?? 0) + w)
        }
        節點 = 項.父
      }
    }

    return 條目.map(項 => {
      const 邊界 = (邊界質量.get(項.原始長度) ?? 0) / 總計
      return {
        文本: 項.文本,
        原始長度: 項.原始長度,
        份額: 項.權重 / 總計,
        邊界份額: 邊界,
        邊界閉合: 邊界 >= 閉合份額門檻,
        字數: 項.字數,
      }
    })
  }

  private 有低置信代(候選: 完成項[]): boolean {
    const 首 = 候選[0]
    if (!首) return false
    let 最大 = 首.置信
    for (const 項 of 候選) if (項.置信 > 最大) 最大 = 項.置信
    let 總計 = 0
    for (const 項 of 候選) 總計 += Math.exp(項.置信 - 最大)
    return 總計 > 0 && 1 / 總計 < 低置信門檻
  }
}
