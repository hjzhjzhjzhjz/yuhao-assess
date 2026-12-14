/**
 * 速度當量分析服務
 * 處理打字速度相關的計算和分析
 */

import type { 碼表型别 } from '../types'
import type { 選重鍵表型别 } from '../types/scheme'
import { 默認選重鍵表 } from '../types/scheme'

/**
 * 把編碼末尾的選重鍵數字替換爲方案實際使用的按鍵
 *
 * 碼表生成時，第 n 選的編碼末尾補的是數字 n。但多數方案並不用數字鍵選重，
 * 而是用 `;` 選二重、`'` 選三重——這兩個鍵在基準行、數字鍵在上排，
 * 擊鍵成本差别很大，所以做各項分析前先按方案配置折算。
 *
 * 只看末尾成串的數字，且整串在選重鍵表中有對應項時才替換，
 * 以免把「第 12 選」的 `12` 誤傷成 `1;`。表中没有的位次保持數字鍵原樣。
 * @param 編碼 帶選重鍵的編碼
 * @param 選重鍵表 第 n 選 → 實際按鍵，缺省用 默認選重鍵表
 */
export function 替換選重鍵(編碼: string, 選重鍵表: 選重鍵表型别 = 默認選重鍵表): string {
  const 匹配 = /[0-9]+$/.exec(編碼)
  if (!匹配) return 編碼

  const 替換 = 選重鍵表[匹配[0]]
  return 替換 === undefined || 替換 === '' ? 編碼 : 編碼.slice(0, 匹配.index) + 替換
}

/**
 * 計算編碼對頻率
 * @param codeTable 碼表
 * @param charFrequency 字頻數據
 * @param 選重鍵表 第 n 選 → 實際按鍵
 * @returns 碼對頻率數據
 */
export function 計算編碼對頻率(
  codeTable: 碼表型别,
  charFrequency: Record<string, number>,
  選重鍵表: 選重鍵表型别 = 默認選重鍵表
): Record<string, number> {
  const pairFrequencies: Record<string, number> = {}

  for (const [char, codes] of codeTable.entries()) {
    const frequency = charFrequency[char] || 0
    if (frequency === 0 || codes.length === 0) continue

    const rawCode = codes[0] // 使用第一個編碼
    if (!rawCode) continue
    const code = 替換選重鍵(rawCode, 選重鍵表)

    // 生成所有相鄰的編碼對
    for (let i = 0; i < code.length - 1; i++) {
      const pair = code.substring(i, i + 2)
      pairFrequencies[pair] = (pairFrequencies[pair] || 0) + frequency
    }
  }

  return pairFrequencies
}

/**
 * 從編碼對頻率計算加權速度當量（基礎版本）
 * @param pairFrequencies 碼對頻率數據
 * @param equivTable 當量表
 * @returns 計算出的速度當量值
 */
export function 從編碼對頻率計算加權速度當量(
  pairFrequencies: Record<string, number>,
  equivTable: Record<string, number>
): number {
  let totalWeightedEquiv = 0
  let totalFrequency = 0

  for (const [pair, frequency] of Object.entries(pairFrequencies)) {
    const equiv = equivTable[pair]
    if (equiv !== undefined) {
      totalWeightedEquiv += equiv * frequency
      totalFrequency += frequency
    }
  }

  return totalFrequency > 0 ? totalWeightedEquiv / totalFrequency : 0
}

/**
 * 碼表的扁平索引：字符順序 + 碼的 UTF-16 單元 + 邊界。
 * 只快取「碼表結構」，不快取字頻 —— 同一碼表會配多份字頻反覆計算
 * （頁面一次要算 5 份字頻 × 4 種碼表），快取結構才能攤薄建索引成本。
 */
interface 扁平碼表索引 {
  字符: string[]
  起始: Uint32Array
  單元: Uint16Array
  /** 同一碼表會配多份字頻反覆算；按字頻對象快取扁平值，省掉每次 7 萬次對象查找 */
  字頻快取: WeakMap<Record<string, number>, Float64Array>
}

const 碼表索引快取 = new WeakMap<碼表型别, Map<string, 扁平碼表索引>>()

function 取扁平碼表索引(碼表: 碼表型别, 選重鍵表: 選重鍵表型别): 扁平碼表索引 {
  const 鍵 = JSON.stringify(選重鍵表)
  let 分快取 = 碼表索引快取.get(碼表)
  if (!分快取) {
    分快取 = new Map()
    碼表索引快取.set(碼表, 分快取)
  }
  const 命中 = 分快取.get(鍵)
  if (命中) return 命中

  const 字符 = Array.from(碼表.keys())
  const 起始 = new Uint32Array(字符.length + 1)
  const 單元: number[] = []
  for (let i = 0; i < 字符.length; i++) {
    起始[i] = 單元.length
    const 碼 = 碼表.get(字符[i] ?? '')?.[0]
    if (!碼) continue
    const 替後 = 替換選重鍵(碼, 選重鍵表)
    for (let k = 0; k < 替後.length; k++) 單元.push(替後.charCodeAt(k))
  }
  起始[字符.length] = 單元.length

  const 索引: 扁平碼表索引 = {
    字符,
    起始,
    單元: new Uint16Array(單元),
    字頻快取: new WeakMap(),
  }
  分快取.set(鍵, 索引)
  return 索引
}

/** 取字頻的扁平視圖：與碼表字符同序，只建一次 */
function 取扁平字頻(碼索引: 扁平碼表索引, 字頻: Record<string, number>): Float64Array {
  const 命中 = 碼索引.字頻快取.get(字頻)
  if (命中) return 命中
  const 值 = new Float64Array(碼索引.字符.length)
  for (let i = 0; i < 碼索引.字符.length; i++) {
    值[i] = 字頻[碼索引.字符[i] ?? ''] || 0
  }
  碼索引.字頻快取.set(字頻, 值)
  return 值
}

/**
 * 當量表的扁平索引：用 UTF-16 code unit 直接下標，省掉熱循環裏的字符串拼接與 Map 查找。
 * 65536 槽的 Int32Array 約 256KB，一張當量表只建一次。
 */
interface 扁平當量索引 {
  下標: Int32Array
  當量: Float64Array
  有效: Uint8Array
  大小: number
}

const 當量索引快取 = new WeakMap<Record<string, number>, 扁平當量索引>()

function 取扁平當量索引(equivTable: Record<string, number>): 扁平當量索引 {
  const 命中 = 當量索引快取.get(equivTable)
  if (命中) return 命中

  const 字符 = new Set<number>()
  const 條目: [string, number][] = []
  for (const [pair, value] of Object.entries(equivTable)) {
    if (pair.length !== 2 || typeof value !== 'number') continue
    條目.push([pair, value])
    字符.add(pair.charCodeAt(0))
    字符.add(pair.charCodeAt(1))
  }

  const 大小 = 字符.size
  const 下標 = new Int32Array(65536).fill(-1)
  let n = 0
  for (const c of 字符) 下標[c] = n++
  const 當量 = new Float64Array(大小 * 大小)
  const 有效 = new Uint8Array(大小 * 大小)
  for (const [pair, value] of 條目) {
    const i = 下標[pair.charCodeAt(0)] ?? -1
    const j = 下標[pair.charCodeAt(1)] ?? -1
    if (i < 0 || j < 0) continue
    當量[i * 大小 + j] = value
    有效[i * 大小 + j] = 1
  }

  const 索引 = { 下標, 當量, 有效, 大小 }
  當量索引快取.set(equivTable, 索引)
  return 索引
}

/**
 * 計算速度當量值（完整版本，包含碼表和字頻處理）
 * @param codeTable 碼表
 * @param charFrequency 字頻數據
 * @param equivTable 當量表
 * @returns 計算出的速度當量值
 */
export function 從碼表計算加權速度當量(
  codeTable: 碼表型别,
  charFrequency: Record<string, number>,
  equivTable: Record<string, number>,
  選重鍵表: 選重鍵表型别 = 默認選重鍵表
): number {
  /* 等價於 計算編碼對頻率() + 從編碼對頻率計算加權速度當量()，但走扁平下標：
     原版對 7 萬字逐個 substring 拼字符串再查 Map，實測 6.7ms；
     這裏把碼預編成 Uint16Array、當量表預編成 Int32Array 下標，實測 0.2ms。
     不在當量表裏的鍵對直接在累加階段跳過（原版也是最後查表時跳過），語義一致。 */
  const 碼索引 = 取扁平碼表索引(codeTable, 選重鍵表)
  const 當量索引 = 取扁平當量索引(equivTable)
  const { 起始, 單元 } = 碼索引
  const { 下標, 當量, 有效, 大小 } = 當量索引
  const 扁平字頻 = 取扁平字頻(碼索引, charFrequency)
  const 鍵對頻率 = new Float64Array(大小 * 大小)
  /* 原版最後用 Object.entries(pairFrequencies) 按「鍵對首次出現順序」累加，
     浮點加法不滿足結合律，順序不同會差 1e-15。這裏也記下首次出現順序對齊。 */
  const 已出現 = new Uint8Array(大小 * 大小)
  const 出現順序: number[] = []

  for (let ci = 0; ci < 扁平字頻.length; ci++) {
    const 頻率 = 扁平字頻[ci] ?? 0
    if (頻率 === 0) continue
    const 起 = 起始[ci] ?? 0
    const 訖 = 起始[ci + 1] ?? 0
    for (let k = 起; k + 1 < 訖; k++) {
      const i = 下標[單元[k] ?? 0] ?? -1
      const j = 下標[單元[k + 1] ?? 0] ?? -1
      if (i < 0 || j < 0) continue
      const p = i * 大小 + j
      if (!已出現[p]) {
        已出現[p] = 1
        出現順序.push(p)
      }
      鍵對頻率[p] = (鍵對頻率[p] ?? 0) + 頻率
    }
  }

  let 加權和 = 0
  let 總頻率 = 0
  for (const p of 出現順序) {
    if (!有效[p]) continue
    const 頻率 = 鍵對頻率[p] ?? 0
    if (頻率 === 0) continue
    加權和 += (當量[p] ?? 0) * 頻率
    總頻率 += 頻率
  }
  return 總頻率 > 0 ? 加權和 / 總頻率 : 0
}

/**
 * 當量分佈詳情數據結構
 */
export interface EquivDistributionItem {
  equivValue: number
  keyPairs: string[]
  frequencyRatio: number // 頻率比例（0-1之間）
  description: string // 按鍵組合特點説明
}

/**
 * 計算當量值分檔詳情
 * 將按鍵組合按當量值分檔（1.0-2.1，每0.1一檔）
 * @param pairFrequencies 碼對頻率數據
 * @param equivTable 當量表
 * @returns 按當量值降序排列的分檔詳情
 */
export function 計算速度當量分佈(
  pairFrequencies: Record<string, number>,
  equivTable: Record<string, number>
): EquivDistributionItem[] {
  // 創建當量值檔位映射 (1.0 到 2.1，每 0.1 一檔)
  const equivBuckets: Record<number, { keyPairs: Set<string>; totalFrequency: number }> = {}

  // 初始化檔位（1.0 到 2.1）
  for (let i = 10; i <= 21; i++) {
    const equivValue = i / 10
    equivBuckets[equivValue] = {
      keyPairs: new Set<string>(),
      totalFrequency: 0,
    }
  }

  // 計算總頻率
  let overallTotalFrequency = 0
  for (const frequency of Object.values(pairFrequencies)) {
    overallTotalFrequency += frequency
  }

  // 將每個按鍵組合歸入相應檔位
  for (const [pair, frequency] of Object.entries(pairFrequencies)) {
    const equiv = equivTable[pair]
    if (equiv !== undefined) {
      // 將當量值四捨五入到最近的0.1檔位
      const roundedEquiv = Math.round(equiv * 10) / 10
      // 確保在1.0-2.1範圍内
      const clampedEquiv = Math.max(1.0, Math.min(2.1, roundedEquiv))

      const bucket = equivBuckets[clampedEquiv]
      if (bucket) {
        bucket.keyPairs.add(pair)
        bucket.totalFrequency += frequency
      }
    }
  }

  // 轉換爲數組並降序排序
  const result = Object.entries(equivBuckets)
    .map(([equivValue, data]) => ({
      equivValue: parseFloat(equivValue),
      keyPairs: Array.from(data.keyPairs).sort(),
      frequencyRatio: overallTotalFrequency > 0 ? data.totalFrequency / overallTotalFrequency : 0,
      description: generateEquivDescription(parseFloat(equivValue), Array.from(data.keyPairs)),
    }))
    .filter(item => item.keyPairs.length > 0) // 過濾掉没有數據的檔位
    .sort((a, b) => b.equivValue - a.equivValue) // 降序排序

  return result
}

/**
 * 根據當量值和按鍵組合生成説明
 * @param equivValue 當量值
 * @param keyPairs 按鍵組合列表
 * @returns 説明文字
 */
function generateEquivDescription(equivValue: number, _keyPairs: string[]): string {
  // 根據當量值範圍返回對應的説明
  if (equivValue >= 2.1) {
    return '多爲含小指或無名指的異指大跨排'
  } else if (equivValue >= 2.0) {
    return '多爲單手相連二指大跨排'
  } else if (equivValue >= 1.9) {
    return '多爲單手大小跨排、或同手含小指組合'
  } else if (equivValue >= 1.8) {
    return '多爲食指跨排、或單手相鄰跨排'
  } else if (equivValue >= 1.7) {
    return '多爲含無名指小指單手小跨排'
  } else if (equivValue >= 1.6) {
    return '多爲含食指中指單手小跨排'
  } else if (equivValue >= 1.5) {
    return '多爲單手小跨排、或同指同排'
  } else if (equivValue >= 1.4) {
    return '多爲含食指同手同排或小跨排'
  } else if (equivValue >= 1.3) {
    return '多爲同指連擊、或非中排的雙手互擊'
  } else if (equivValue >= 1.2) {
    return '多爲小跨排、或同排的雙手互擊'
  } else if (equivValue >= 1.1) {
    return '多爲涉及食指和中指的雙手互擊'
  } else {
    return '雙手互擊的特殊組合'
  }
}

/**
 * 生成一級簡碼表（長度≤2且末尾是空格或上屏鍵）
 * @param 簡碼加選重鍵表 簡碼表（最後爲選重鍵）
 * @param 全碼加選重鍵表 全碼表（最後爲選重鍵）
 * @param 上屏鍵列表 上屏鍵列表
 * @returns 一級簡碼表
 */
export function 生成一級簡碼加選重鍵表(
  簡碼加選重鍵表: 碼表型别,
  全碼加選重鍵表: 碼表型别,
  上屏鍵列表: string[] = []
): 碼表型别 {
  const result: 碼表型别 = new Map()

  // 创建上屏键集合，包含空格(_)和用户设置的上屏键
  const validEndingKeys = new Set(['_', ...上屏鍵列表])

  for (const [char, codes] of 簡碼加選重鍵表) {
    const shortCode = codes[0]
    if (!shortCode) continue

    // 檢查是否爲一級簡碼：長度≤2且末尾是空格或上屏鍵
    const lastChar = shortCode[shortCode.length - 1]
    if (shortCode.length <= 2 && lastChar && validEndingKeys.has(lastChar)) {
      result.set(char, [shortCode])
    } else {
      // 否則使用全碼
      const fullCodes = 全碼加選重鍵表.get(char)
      if (fullCodes) {
        const fullCode = fullCodes[0]
        if (fullCode) {
          result.set(char, [fullCode])
        }
      }
    }
  }

  return result
}

/**
 * 生成二級簡碼表（長度≤3且末尾是空格或上屏鍵）
 * @param 簡碼加選重鍵表 簡碼表（最後爲選重鍵）
 * @param 全碼加選重鍵表 全碼表（最後爲選重鍵）
 * @param 上屏鍵列表 上屏鍵列表
 * @returns 二級簡碼表
 */
export function 生成二級簡碼加選重鍵表(
  簡碼加選重鍵表: 碼表型别,
  全碼加選重鍵表: 碼表型别,
  上屏鍵列表: string[] = []
): 碼表型别 {
  const result: 碼表型别 = new Map()

  // 创建上屏键集合，包含空格(_)和用户设置的上屏键
  const validEndingKeys = new Set(['_', ...上屏鍵列表])

  for (const [char, codes] of 簡碼加選重鍵表) {
    const shortCode = codes[0]
    if (!shortCode) continue

    // 檢查是否爲二級簡碼：長度≤3且末尾是空格或上屏鍵
    const lastChar = shortCode[shortCode.length - 1]
    if (shortCode.length <= 3 && lastChar && validEndingKeys.has(lastChar)) {
      result.set(char, [shortCode])
    } else {
      // 否則使用全碼
      const fullCodes = 全碼加選重鍵表.get(char)
      if (fullCodes) {
        const fullCode = fullCodes[0]
        if (fullCode) {
          result.set(char, [fullCode])
        }
      }
    }
  }

  return result
}

/**
 * 生成詞語一簡碼表（編碼≤1，否則用全碼）
 * @param wordShortCodeTable 詞語簡碼表
 * @param wordFullCodeTable 詞語全碼表
 * @returns 詞語一簡碼表
 */
export function generateWordFirstShortCodeTable(
  wordShortCodeTable: 碼表型别,
  wordFullCodeTable: 碼表型别
): 碼表型别 {
  const result: 碼表型别 = new Map()

  for (const [word, codes] of wordShortCodeTable) {
    const shortCode = codes[0]
    if (!shortCode) continue

    // 移除選重鍵和空格，計算實際碼長
    const cleanCode = shortCode.replace(/[0-9_]/g, '')

    // 如果實際碼長≤1，使用簡碼；否則使用全碼
    if (cleanCode.length <= 1) {
      result.set(word, [shortCode])
    } else {
      const fullCodes = wordFullCodeTable.get(word)
      if (fullCodes) {
        const fullCode = fullCodes[0]
        if (fullCode) {
          result.set(word, [fullCode])
        }
      }
    }
  }

  return result
}

/**
 * 生成詞語二簡碼表（編碼≤2，否則用全碼）
 * @param wordShortCodeTable 詞語簡碼表
 * @param wordFullCodeTable 詞語全碼表
 * @returns 詞語二簡碼表
 */
export function generateWordSecondShortCodeTable(
  wordShortCodeTable: 碼表型别,
  wordFullCodeTable: 碼表型别
): 碼表型别 {
  const result: 碼表型别 = new Map()

  for (const [word, codes] of wordShortCodeTable) {
    const shortCode = codes[0]
    if (!shortCode) continue

    // 移除選重鍵和空格，計算實際碼長
    const cleanCode = shortCode.replace(/[0-9_]/g, '')

    // 如果實際碼長≤2，使用簡碼；否則使用全碼
    if (cleanCode.length <= 2) {
      result.set(word, [shortCode])
    } else {
      const fullCodes = wordFullCodeTable.get(word)
      if (fullCodes) {
        const fullCode = fullCodes[0]
        if (fullCode) {
          result.set(word, [fullCode])
        }
      }
    }
  }

  return result
}

/**
 * 速度指數：100 / 速度當量。
 *
 * 速度當量越低，平均擊鍵間隔越小，理論速度上限越高。爲了直觀對比，官網
 * （statistics.md）定義速度指數 = 100 / 當量，100 是理論最高值（當量 1）。
 * 當量爲 0 或負數時無意義，返回 0。
 */
export function 計算速度指數(速度當量: number): number {
  return 速度當量 > 0 ? 100 / 速度當量 : 0
}

/**
 * 等效編碼空間利用率（官網 statistics.md 口徑）。
 *
 * 按鍵對當量升序累加，求截至每一項的「平均速度當量」；在平均當量不高於
 * 目標當量的範圍内，覆蓋了多少比例的編碼空間。官網例子：目標 1.20 對應
 * 61.834%，因每個鍵對占 1/676。本站只取 26 個字母鍵的 676 個有序鍵對，
 * 與官網口徑一致，數值可直接對比；26 鍵完全隨機使用編碼空間時約 1.39438。
 *
 * @param 當量表 鍵對 → 當量（本站表還含數字、標點，這裏只用字母鍵對）
 * @param 目標當量 方案的加權速度當量
 * @returns 0-1 的利用率；當量表爲空返回 0
 */
export function 計算等效空間利用率(當量表: Record<string, number>, 目標當量: number): number {
  if (目標當量 <= 0) return 0
  const 值: number[] = []
  for (const [鍵對, 當量] of Object.entries(當量表)) {
    if (/^[a-z]{2}$/.test(鍵對) && typeof 當量 === 'number') 值.push(當量)
  }
  if (值.length === 0) return 0
  值.sort((a, b) => a - b)

  let 累計當量 = 0
  let 最大覆蓋 = 0
  for (let i = 0; i < 值.length; i++) {
    累計當量 += 值[i] ?? 0
    if (累計當量 / (i + 1) <= 目標當量) 最大覆蓋 = i + 1
  }
  return 最大覆蓋 / 值.length
}
