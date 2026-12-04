/**
 * HFNGMF v1 容器读写（`.hng`）
 *
 * 逐项对齐 Hime 的 `crates/hime-core/src/ngram.rs`（读取/打分）与
 * `crates/hime-core/src/user_ngram.rs::Counts::image`（写入）。格式要点：
 *
 * - 256 字节头 + 13 段，每段按 64 字节对齐；magic `HFNGMF01`。
 * - 词表 id：0 = UNK、1 = BOS、2 = EOS，其后按一元频数降序。
 * - 打分是三级插值：`P1 = uni`、`P2 = s2 + λ2·P1`、`P3 = s3 + λ3·P2`。
 * - 行布局：`n|0x80`、mode、λ(bf16)、scale(bf16)、n(扩展时 u16)、后继 id 表、
 *   后继质量表（`code_bits = 8` 为 1 字节量化码，`16` 为 bf16）。
 *
 * 行引用 `ref = 分区内字节偏移 + 1`，最高位标记热区。整句模型把行都写在冷区，
 * 热 × 热三元矩阵照样填上冷区引用，读取端按引用位判断分区，行为一致。
 */

export const CP_BOS = 0x0002
export const CP_EOS = 0x0003

const MAGIC = 'HFNGMF01'
const HEADER_SIZE = 256
const ALIGN = 64
const ID_UNK = 0
const ID_BOS = 1
const INVALID_ID = 0xffff
const SECT_COUNT = 13

const 段_CPMAP = 0
const 段_UNI = 1
const 段_BI_INDEX = 2
const 段_TRI_DIR = 3
const 段_HOT_TRI = 4
const 段_BI_ROWS_HOT = 5
const 段_TRI_ROWS_HOT = 6
const 段_BI_ROWS_COLD = 7
const 段_TRI_KEYS = 8
const 段_TRI_RECS = 9
const 段_TRI_ROWS_COLD = 10
const 段_META = 11
const 段_ID_CP = 12

/** 用户模型的 meta 标记：两个读取端互相拒收 */
export const 用户模型標記 = '"hime-kind":"user-ngram"'

// ---- bf16 ----

let bf16表: Float64Array | null = null

/** bf16 位型 → f64（与 Hime 的 `bf16_to_f64` 一致） */
function bf16轉數值(位: number): number {
  if (!bf16表) {
    const 緩衝 = new DataView(new ArrayBuffer(4))
    const 表 = new Float64Array(0x10000)
    for (let i = 0; i < 0x10000; i++) {
      緩衝.setUint32(0, i << 16)
      表[i] = 緩衝.getFloat32(0)
    }
    bf16表 = 表
  }
  return bf16表[位] ?? 0
}

const bf16寫入緩衝 = new DataView(new ArrayBuffer(4))

/** f64 → bf16 位型（就近取偶，溢出饱和到最大有限值） */
export function 數值轉bf16(值: number): number {
  if (!(值 > 0)) return 0
  bf16寫入緩衝.setFloat32(0, 值)
  const 位 = bf16寫入緩衝.getUint32(0)
  let 窄 = 位 >>> 16
  const 餘 = 位 & 0xffff
  if (餘 > 0x8000 || (餘 === 0x8000 && (窄 & 1) === 1)) 窄 += 1
  if (窄 >= 0x7f80) return 0x7f7f
  return 窄
}

// ---- 读取 ----

/** 模型头字段（面板展示用） */
export interface 模型信息介面 {
  格式: string
  詞表大小: number
  熱區上限: number
  二元行數: number
  三元行數: number
  碼位寬度: number
  量化倍頻程: number
  文件字節: number
  構建標識: string
  元數據: string
  類型: '整句' | '用户'
}

export class 模型讀取錯誤 extends Error {}

/** 已加載的 `.hng` 模型（只读） */
export class 整句語言模型 {
  readonly 信息: 模型信息介面

  private 數據: Uint8Array
  private 視圖: DataView
  private 段: Int32Array
  private 詞表: number
  private 熱區: number
  private 碼寬: number
  private pow2: Float64Array | null
  private 逆詞表: Uint16Array

  private constructor(數據: Uint8Array) {
    this.數據 = 數據
    this.視圖 = new DataView(數據.buffer, 數據.byteOffset, 數據.byteLength)
    const 文件長 = 數據.byteLength
    if (文件長 < HEADER_SIZE) throw new 模型讀取錯誤('文件太短，不是 HFNGMF v1 模型')
    for (let i = 0; i < 8; i++) {
      if (數據[i] !== MAGIC.charCodeAt(i)) throw new 模型讀取錯誤('magic 不是 HFNGMF01')
    }
    if (this.u32(8) !== 1) throw new 模型讀取錯誤('版本不是 1')
    if (this.u32(12) !== HEADER_SIZE) throw new 模型讀取錯誤('header_size 不是 256')
    if (this.u32(24) !== ALIGN) throw new 模型讀取錯誤('align 不是 64')
    const 聲明長 = this.u64(16)
    if (聲明長 !== 文件長) throw new 模型讀取錯誤(`聲明大小 ${聲明長} 與實際 ${文件長} 不符`)
    if (數據[48] !== 3) throw new 模型讀取錯誤('order 不是 3')
    const 碼寬 = 數據[49] ?? 0
    if (碼寬 !== 8 && 碼寬 !== 16) throw new 模型讀取錯誤(`code_bits ${碼寬} 非法`)
    this.碼寬 = 碼寬
    const 倍頻程 = 數據[51] ?? 0
    if (碼寬 === 8 && (倍頻程 < 1 || 倍頻程 > 32)) throw new 模型讀取錯誤('code_range 非法')
    this.詞表 = this.u32(32)
    this.熱區 = this.u32(36)
    if (this.詞表 < 3 || this.詞表 > INVALID_ID) throw new 模型讀取錯誤('vocab 非法')
    if (this.熱區 < 3 || this.熱區 > Math.min(this.詞表, 4096))
      throw new 模型讀取錯誤('hot_limit 非法')
    if (this.u16(52) !== ID_BOS || this.u16(54) !== 2) throw new 模型讀取錯誤('BOS/EOS id 非法')

    const 段 = new Int32Array(SECT_COUNT)
    for (let i = 0; i < SECT_COUNT; i++) 段[i] = this.u64(56 + 8 * i)
    for (let i = 0; i < SECT_COUNT; i++) {
      const 結束 = i + 1 < SECT_COUNT ? (段[i + 1] as number) : 文件長
      段[i] = 段[i] as number
      if (
        (段[i] as number) < HEADER_SIZE ||
        (段[i] as number) % ALIGN !== 0 ||
        (段[i] as number) > 結束
      ) {
        throw new 模型讀取錯誤(`第 ${i} 段起止非法`)
      }
    }
    this.段 = 段

    const meta長 = this.u64(168)
    const meta起 = 段[段_META] as number
    this.信息 = {
      格式: 'HFNGMF v1',
      詞表大小: this.詞表,
      熱區上限: this.熱區,
      二元行數: this.u32(40),
      三元行數: this.u32(44),
      碼位寬度: 碼寬,
      量化倍頻程: 倍頻程,
      文件字節: 文件長,
      構建標識: this.取字符串(232, 16),
      元數據: meta長 > 0 ? this.取字符串(meta起, meta長) : '',
      類型: '整句',
    }

    // 反查：cp 是 0..0xFFFF 的全表，16 位宽，直接建一份 Uint16Array 更好查
    const 逆 = new Uint16Array(0x10000)
    for (let cp = 0; cp < 0x10000; cp++) 逆[cp] = this.u16((段[段_CPMAP] as number) + cp * 2)
    this.逆詞表 = 逆

    this.pow2 =
      碼寬 === 8
        ? (() => {
            const 表 = new Float64Array(256)
            for (let q = 0; q < 256; q++) 表[q] = 2 ** ((-q * 倍頻程) / 255)
            return 表
          })()
        : null
  }

  /** 从字节流加载（浏览器里就是 fetch 回来的 ArrayBuffer） */
  static 讀取(數據: Uint8Array): 整句語言模型 {
    return new 整句語言模型(數據)
  }

  private u16(偏移: number): number {
    return this.視圖.getUint16(偏移, true)
  }
  private u32(偏移: number): number {
    return this.視圖.getUint32(偏移, true)
  }
  private u64(偏移: number): number {
    return Number(this.視圖.getBigUint64(偏移, true))
  }
  private 取字符串(偏移: number, 長度: number): string {
    const 切片 = this.數據.subarray(偏移, 偏移 + 長度)
    let 末 = 切片.indexOf(0)
    if (末 < 0) 末 = 切片.length
    return new TextDecoder().decode(切片.subarray(0, 末)).trimEnd()
  }

  /** 码点 → 词表 id；越界或未登录返回 undefined */
  private 取id(cp: number): number | undefined {
    if (cp < 0 || cp >= 0x10000) return undefined
    const id = this.逆詞表[cp]
    return id === INVALID_ID || id === undefined ? undefined : id
  }

  private 取id或UNK(cp: number): number {
    return this.取id(cp) ?? ID_UNK
  }

  /** 解析行引用为 (起始偏移, 后继数) */
  private 取行(ref: number, 熱基址: number, 冷基址: number): [number, number] | null {
    if (ref === 0) return null
    const 序 = (ref & 0x7fffffff) - 1
    const 基址 = (ref & 0x80000000) !== 0 ? 熱基址 : 冷基址
    const 起 = 基址 + 序
    const 首 = this.數據[起] ?? 0
    const n = (首 & 0x80) !== 0 ? this.u16(起 + 6) : 首 & 0x7f
    return n === 0 ? null : [起, n]
  }

  /** 行内查后继位置（升序 id，短行线性、长行二分） */
  private 找後繼(id起: number, n: number, 目標: number): number | null {
    if (n <= 16) {
      for (let i = 0; i < n; i++) {
        const v = this.u16(id起 + i * 2)
        if (v === 目標) return i
        if (v > 目標) return null
      }
      return null
    }
    let 低 = 0
    let 高 = n
    while (低 < 高) {
      const 中 = (低 + 高) >> 1
      if (this.u16(id起 + 中 * 2) < 目標) 低 = 中 + 1
      else 高 = 中
    }
    return 低 < n && this.u16(id起 + 低 * 2) === 目標 ? 低 : null
  }

  /** 一行的 (λ, 目标质量)；无行时 (1, 0)，有行但无该后继时 (λ, 0) */
  private 取λ質量(ref: number, 熱基址: number, 冷基址: number, 目標: number): [number, number] {
    const 行 = this.取行(ref, 熱基址, 冷基址)
    if (!行) return [1, 0]
    const [起, n] = 行
    const λ = bf16轉數值(this.u16(起 + 2))
    const 位 = this.找後繼(起 + 8, n, 目標)
    if (位 === null) return [λ, 0]
    const 碼起 = 起 + 8 + 2 * n
    if (this.碼寬 === 8) {
      const 標度 = bf16轉數值(this.u16(起 + 4))
      const 碼 = this.數據[碼起 + 位] ?? 0
      return [λ, 標度 * (this.pow2?.[碼] ?? 0)]
    }
    return [λ, bf16轉數值(this.u16(碼起 + 位 * 2))]
  }

  /** 二元行分区基址 */
  private 二元基址(): [number, number] {
    return [this.段[段_BI_ROWS_HOT] as number, this.段[段_BI_ROWS_COLD] as number]
  }
  private 三元基址(): [number, number] {
    return [this.段[段_TRI_ROWS_HOT] as number, this.段[段_TRI_ROWS_COLD] as number]
  }

  /** 三元上下文 (prev2=a, prev1=b) 的行引用 */
  private 取三元引用(a: number, b: number): number {
    if (a < this.熱區 && b < this.熱區) {
      return this.u32((this.段[段_HOT_TRI] as number) + (b * this.熱區 + a) * 4)
    }
    const 鍵起 = this.段[段_TRI_KEYS] as number
    const 低 = this.u32((this.段[段_TRI_DIR] as number) + b * 4)
    const 高 = this.u32((this.段[段_TRI_DIR] as number) + (b + 1) * 4)
    if (低 === 高) return 0
    const 位 = this.桶查找(鍵起, 低, 高, a)
    if (位 === null) return 0
    return this.u32((this.段[段_TRI_RECS] as number) + 位 * 4)
  }

  private 桶查找(鍵起: number, 低: number, 高: number, 目標: number): number | null {
    const 首 = this.u16(鍵起 + 低 * 2)
    const 末 = this.u16(鍵起 + (高 - 1) * 2)
    if (目標 < 首 || 目標 > 末) return null
    let 位置 = 低
    if (末 !== 首) {
      位置 = 低 + Math.floor(((高 - 低 - 1) * (目標 - 首)) / (末 - 首))
      if (位置 >= 高) 位置 = 高 - 1
    }
    while (位置 < 高 && this.u16(鍵起 + 位置 * 2) < 目標) {
      位置 += 1
      if (位置 < 高 && this.u16(鍵起 + 位置 * 2) < 目標) {
        let a = 位置
        let b = 高
        while (a < b) {
          const m = (a + b) >> 1
          if (this.u16(鍵起 + m * 2) < 目標) a = m + 1
          else b = m
        }
        位置 = a
        break
      }
    }
    if (位置 < 高 && this.u16(鍵起 + 位置 * 2) === 目標) return 位置
    return null
  }

  /** P1(target) —— 一元概率，未登录码点落到 UNK 桶 */
  unigram(cp: number): number {
    return bf16轉數值(this.u16((this.段[段_UNI] as number) + this.取id或UNK(cp) * 2))
  }

  private 取一元id(id: number): number {
    return bf16轉數值(this.u16((this.段[段_UNI] as number) + id * 2))
  }

  /** log P(target | prev2, prev1)，三级插值后取自然对数（下限 1e-300） */
  logp(prev2: number, prev1: number, target: number): number {
    const 目標 = this.取id或UNK(target)
    const p1 = this.取一元id(目標)
    const i2 = this.取id(prev1)
    const i1 = this.取id(prev2)

    let λ2 = 1
    let s2 = 0
    if (i2 !== undefined && i2 !== ID_BOS) {
      const ref = this.u32((this.段[段_BI_INDEX] as number) + i2 * 4)
      const [a, b] = this.二元基址()
      ;[λ2, s2] = this.取λ質量(ref, a, b, 目標)
    }
    const p2 = s2 + λ2 * p1

    let λ3 = 1
    let s3 = 0
    if (i1 !== undefined && i2 !== undefined) {
      const ref = this.取三元引用(i1, i2)
      const [a, b] = this.三元基址()
      ;[λ3, s3] = this.取λ質量(ref, a, b, 目標)
    }
    const p3 = s3 + λ3 * p2
    return Math.log(Math.max(p3, 1e-300))
  }

  /** 码点是否在该模型词表内 */
  有詞(cp: number): boolean {
    return this.取id(cp) !== undefined
  }

  /** 词表 cp（用于面板展示） */
  詞表碼點(id: number): number {
    if (id < 0 || id >= this.詞表) return 0
    return this.u32((this.段[段_ID_CP] as number) + id * 4)
  }
}

// ---- 写入 ----

export interface 行内容 {
  /** 后继 id → 质量（已归一化前的 s 值） */
  後繼: Map<number, number>
  λ: number
}

export interface 模型寫入參數 {
  詞表: number[]
  /** 一元概率，按 id 索引；长度须等于词表长度 */
  一元: Float64Array
  二元行: Map<number, 行内容>
  三元行: Map<number, 行内容>
  熱區: number
  倍頻程: number
  構建標識: string
  元數據: string
}

function 對齊64(值: number): number {
  return Math.floor((值 + ALIGN - 1) / ALIGN) * ALIGN
}

/** 8 位量化：每行以最大质量为标度，码按 log 动态范围取整 */
function 量化行(
  後繼: Map<number, number>,
  倍頻程: number
): { ids: number[]; 碼: number[]; 標度: number; λ: number } {
  const 條目 = [...後繼.entries()].sort((a, b) => a[0] - b[0])
  const ids = 條目.map(項 => 項[0])
  let 最大 = 0
  for (const [, 質量] of 條目) if (質量 > 最大) 最大 = 質量
  if (最大 <= 0) return { ids: [], 碼: [], 標度: 0, λ: 1 }
  const 碼: number[] = []
  let 合計 = 0
  for (const [, 質量] of 條目) {
    const 比 = Math.max(質量, 1e-30) / 最大
    let q = Math.round((-Math.log2(比) * 255) / 倍頻程)
    if (q < 0) q = 0
    if (q > 255) q = 255
    碼.push(q)
    合計 += 最大 * 2 ** ((-q * 倍頻程) / 255)
  }
  return { ids, 碼, 標度: 最大, λ: Math.max(0, 1 - 合計) }
}

function 寫行(
  輸出: Uint8Array,
  位置: number,
  ids: number[],
  碼: number[],
  標度: number,
  λ: number
): number {
  const n = ids.length
  輸出[位置] = n > 0x7f ? 0x80 : n
  輸出[位置 + 1] = 0
  const 視圖 = new DataView(輸出.buffer, 輸出.byteOffset)
  視圖.setUint16(位置 + 2, 數值轉bf16(λ), true)
  視圖.setUint16(位置 + 4, 數值轉bf16(標度), true)
  視圖.setUint16(位置 + 6, n > 0x7f ? n : 0, true)
  for (let i = 0; i < n; i++) 視圖.setUint16(位置 + 8 + i * 2, ids[i] as number, true)
  for (let i = 0; i < n; i++) 輸出[位置 + 8 + n * 2 + i] = 碼[i] as number
  return 8 + n * 2 + n
}

/** 把词表、一元、二元/三元行序列化成 HFNGMF v1 字节流 */
export function 寫入模型(參數: 模型寫入參數): Uint8Array {
  const 詞表 = 參數.詞表
  const 詞表數 = 詞表.length
  const 熱區 = 參數.熱區
  const 倍頻程 = 參數.倍頻程

  // ---- 二元行 ----
  const 二元冷: Uint8Array[] = []
  let 二元冷長 = 0
  const 二元引用 = new Uint32Array(詞表數)
  let 二元行數 = 0

  for (const [prev, 行] of [...參數.二元行.entries()].sort((a, b) => a[0] - b[0])) {
    if (prev >= 詞表數) continue
    const { ids, 碼, 標度, λ } = 量化行(行.後繼, 倍頻程)
    if (ids.length === 0) continue
    const 緩衝 = new Uint8Array(8 + ids.length * 3)
    寫行(緩衝, 0, ids, 碼, 標度, λ)
    二元引用[prev] = 二元冷長 + 1
    二元冷.push(緩衝)
    二元冷長 += 緩衝.length
    二元行數 += 1
  }

  // ---- 三元行：按 (prev1, older) 排序，保证目录单调 ----
  const 三元條目: { older: number; prev1: number; 字節: Uint8Array }[] = []
  for (const [鍵, 行] of 參數.三元行) {
    const prev1 = 鍵 & 0xffff
    const older = 鍵 >>> 16
    if (prev1 >= 詞表數 || older >= 詞表數) continue
    const { ids, 碼, 標度, λ } = 量化行(行.後繼, 倍頻程)
    if (ids.length === 0) continue
    const 字節 = new Uint8Array(8 + ids.length * 3)
    寫行(字節, 0, ids, 碼, 標度, λ)
    三元條目.push({ older, prev1, 字節 })
  }
  三元條目.sort((a, b) => a.prev1 - b.prev1 || a.older - b.older)

  const 三元冷: Uint8Array[] = []
  let 三元冷長 = 0
  const 三元鍵: number[] = []
  const 三元前字: number[] = []
  const 三元引用: number[] = []
  const 目録 = new Uint32Array(詞表數 + 1)

  let 當前prev1 = -1
  for (const 條目 of 三元條目) {
    // 目录里所有小于本 prev1 的桶在开始时就已确定结束位置
    for (let b = 當前prev1 + 1; b <= 條目.prev1; b++) 目録[b] = 三元鍵.length
    當前prev1 = 條目.prev1
    三元鍵.push(條目.older)
    三元前字.push(條目.prev1)
    三元引用.push(三元冷長 + 1)
    三元冷.push(條目.字節)
    三元冷長 += 條目.字節.length
  }
  for (let b = 當前prev1 + 1; b <= 詞表數; b++) 目録[b] = 三元鍵.length

  const 三元行數 = 三元鍵.length

  // ---- 段布局 ----
  const cpmap長 = 0x10000 * 2
  const uni長 = 詞表數 * 2
  const biIndex長 = 詞表數 * 4
  const triDir長 = (詞表數 + 1) * 4
  const hotTri長 = 熱區 * 熱區 * 4
  const triKeys長 = 三元鍵.length * 2
  const triRecs長 = 三元引用.length * 4
  const meta字節 = new TextEncoder().encode(參數.元數據)
  const meta長 = meta字節.length
  const meta填充 = 對齊64(meta長)
  const idCp長 = 詞表數 * 4
  const 三元冷總長 = 三元冷長
  const 二元冷總長 = 二元冷長

  const 段 = new Array<number>(SECT_COUNT).fill(0)
  let 游標 = HEADER_SIZE
  const 段長 = [
    cpmap長,
    uni長,
    biIndex長,
    triDir長,
    hotTri長,
    0, // bi_rows_hot
    0, // tri_rows_hot
    二元冷總長,
    triKeys長,
    triRecs長,
    三元冷總長,
    meta填充,
    idCp長,
  ]
  for (let i = 0; i < SECT_COUNT; i++) {
    段[i] = 游標
    游標 = 對齊64(游標 + (段長[i] as number))
  }
  const 文件長 = 游標

  const 輸出 = new Uint8Array(文件長)
  const 視圖 = new DataView(輸出.buffer)
  for (let i = 0; i < 8; i++) 輸出[i] = MAGIC.charCodeAt(i)
  視圖.setUint32(8, 1, true)
  視圖.setUint32(12, HEADER_SIZE, true)
  視圖.setBigUint64(16, BigInt(文件長), true)
  視圖.setUint32(24, ALIGN, true)
  視圖.setUint32(28, 0, true)
  視圖.setUint32(32, 詞表數, true)
  視圖.setUint32(36, 熱區, true)
  視圖.setUint32(40, 二元行數, true)
  視圖.setUint32(44, 三元行數, true)
  輸出[48] = 3
  輸出[49] = 8
  輸出[50] = 0
  輸出[51] = 倍頻程
  視圖.setUint16(52, ID_BOS, true)
  視圖.setUint16(54, 2, true)
  for (let i = 0; i < SECT_COUNT; i++) 視圖.setBigUint64(56 + 8 * i, BigInt(段[i] as number), true)
  視圖.setBigUint64(160, BigInt(段[段_TRI_ROWS_HOT] as number), true)
  視圖.setBigUint64(168, BigInt(meta長), true)
  let 桶最大 = 0
  for (let b = 0; b < 詞表數; b++) {
    const 差 = (目録[b + 1] as number) - (目録[b] as number)
    if (差 > 桶最大) 桶最大 = 差
  }
  視圖.setUint32(192, 桶最大, true)
  for (let i = 0; i < 參數.構建標識.length && i < 16; i++)
    輸出[232 + i] = 參數.構建標識.charCodeAt(i)

  // 1. cpmap
  const cpmap = new Uint16Array(輸出.buffer, 段[段_CPMAP] as number, 0x10000)
  cpmap.fill(INVALID_ID)
  for (let id = 1; id < 詞表數; id++) {
    const cp = 詞表[id] as number
    if (cp >= 0 && cp < 0x10000) cpmap[cp] = id
  }
  // 2. 一元概率
  for (let id = 0; id < 詞表數; id++)
    視圖.setUint16((段[段_UNI] as number) + id * 2, 數值轉bf16(參數.一元[id] as number), true)
  // 3. 二元引用
  for (let id = 0; id < 詞表數; id++)
    視圖.setUint32((段[段_BI_INDEX] as number) + id * 4, 二元引用[id] as number, true)
  // 4. 三元目录
  for (let b = 0; b <= 詞表數; b++)
    視圖.setUint32((段[段_TRI_DIR] as number) + b * 4, 目録[b] as number, true)
  // 8/9. 三元键与引用
  for (let i = 0; i < 三元鍵.length; i++) {
    視圖.setUint16((段[段_TRI_KEYS] as number) + i * 2, 三元鍵[i] as number, true)
    視圖.setUint32((段[段_TRI_RECS] as number) + i * 4, 三元引用[i] as number, true)
  }
  // 7. 二元行
  let 位置 = 段[段_BI_ROWS_COLD] as number
  for (const 緩衝 of 二元冷) {
    輸出.set(緩衝, 位置)
    位置 += 緩衝.length
  }
  // 11. 三元行
  位置 = 段[段_TRI_ROWS_COLD] as number
  for (const 緩衝 of 三元冷) {
    輸出.set(緩衝, 位置)
    位置 += 緩衝.length
  }
  // 12. meta
  輸出.set(meta字節, 段[段_META] as number)
  // 13. id → cp
  for (let id = 0; id < 詞表數; id++)
    視圖.setUint32((段[段_ID_CP] as number) + id * 4, 詞表[id] as number, true)

  // 热 × 热矩阵：填冷区引用（读取端按引用最高位判断分区）
  for (let i = 0; i < 三元鍵.length; i++) {
    const older = 三元鍵[i] as number
    const prev1 = 三元前字[i] as number
    if (older >= 熱區 || prev1 >= 熱區) continue
    視圖.setUint32(
      (段[段_HOT_TRI] as number) + (prev1 * 熱區 + older) * 4,
      三元引用[i] as number,
      true
    )
  }

  return 輸出
}
