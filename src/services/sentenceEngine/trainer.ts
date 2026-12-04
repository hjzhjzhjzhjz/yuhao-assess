/**
 * 由語料訓練 HFNGMF v1 整句模型
 *
 * 口徑對齊 Hime 的讀取端三級插值：
 * `P1 = uni`、`P2 = s2 + λ2·P1`、`P3 = s3 + λ3·P2`。
 * 這裏用絶對折扣（absolute discount）産生 `s`，`λ` 由「1 − 已寫入質量」直接算出，
 * 因此剪枝後仍然歸一，讀取端的退避質量不會被憑空放大。
 */

import type { 模型寫入參數, 行内容 } from './hfngmf'
import { CP_BOS, CP_EOS, 寫入模型 } from './hfngmf'

export interface 訓練選項 {
  /** 詞表上限（含 UNK/BOS/EOS），默認 20000 */
  詞表上限?: number
  /** 熱區上限，默認 256 */
  熱區?: number
  /** 8 位量化倍頻程，默認 24 */
  倍頻程?: number
  /** 二元行保留後繼數，默認 48 */
  二元保留?: number
  /** 三元行保留後繼數，默認 16 */
  三元保留?: number
  /** 絶對折扣，默認 0.5 */
  折扣?: number
  /** 低於此頻數的三元後繼直接丢掉，默認 2 */
  三元最小頻數?: number
  /** 一元加性平滑，默認 0.4 */
  一元平滑?: number
  /** 構建標識 */
  標識?: string
}

export interface 訓練結果 {
  字節: Uint8Array
  統計: {
    句數: number
    字數: number
    詞表: number
    二元行: number
    三元行: number
    訓練毫秒: number
  }
}

/** 語料裏可以進模型的碼點：BMP、可打印、不是保留控制碼 */
function 可取(cp: number): boolean {
  return cp >= 0x20 && cp < 0x10000 && cp !== CP_BOS && cp !== CP_EOS && cp !== 0x7f
}

interface 計數 {
  一元: Map<number, number>
  二元: Map<number, Map<number, number>>
  二元總: Map<number, number>
  三元: Map<number, Map<number, number>>
  三元總: Map<number, number>
  總計: number
}

function 統計(句子列表: Iterable<string>): 計數 {
  const 一元 = new Map<number, number>()
  const 二元 = new Map<number, Map<number, number>>()
  const 二元總 = new Map<number, number>()
  const 三元 = new Map<number, Map<number, number>>()
  const 三元總 = new Map<number, number>()
  let 總計 = 0

  const 記一元 = (cp: number) => {
    一元.set(cp, (一元.get(cp) ?? 0) + 1)
    總計 += 1
  }
  const 記二元 = (prev: number, cp: number) => {
    let 行 = 二元.get(prev)
    if (!行) {
      行 = new Map()
      二元.set(prev, 行)
    }
    行.set(cp, (行.get(cp) ?? 0) + 1)
    二元總.set(prev, (二元總.get(prev) ?? 0) + 1)
  }
  const 記三元 = (a: number, b: number, cp: number) => {
    const 鍵 = a * 0x10000 + b
    let 行 = 三元.get(鍵)
    if (!行) {
      行 = new Map()
      三元.set(鍵, 行)
    }
    行.set(cp, (行.get(cp) ?? 0) + 1)
    三元總.set(鍵, (三元總.get(鍵) ?? 0) + 1)
  }

  for (const 句 of 句子列表) {
    let a = CP_BOS
    let b = CP_BOS
    for (const 字 of 句) {
      const cp = 字.codePointAt(0)
      if (cp === undefined || !可取(cp)) continue
      記一元(cp)
      記二元(b, cp)
      記三元(a, b, cp)
      a = b
      b = cp
    }
    // 句尾：EOS 作爲目標，讓解碼器的 EOS 轉移有真實概率
    記一元(CP_EOS)
    記二元(b, CP_EOS)
    記三元(a, b, CP_EOS)
  }

  return { 一元, 二元, 二元總, 三元, 三元總, 總計 }
}

/** 把一張「目標 → 次數」表折算成 (質量表, λ) */
function 折算行(
  次數: Map<number, number>,
  總量: number,
  折扣: number,
  保留: number,
  最小頻數: number,
  cp轉id: (cp: number) => number | undefined
): 行内容 | null {
  if (總量 <= 0) return null
  const 條目 = [...次數.entries()]
    .filter(([, 次]) => 次 >= 最小頻數)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 保留)
  if (條目.length === 0) return null

  const 後繼 = new Map<number, number>()
  let 合計 = 0
  for (const [cp, 次] of 條目) {
    const id = cp轉id(cp)
    if (id === undefined) continue
    const 質量 = Math.max(次 - 折扣, 0) / 總量
    if (質量 <= 0) continue
    後繼.set(id, (後繼.get(id) ?? 0) + 質量)
    合計 += 質量
  }
  if (後繼.size === 0) return null
  return { 後繼, λ: Math.max(0, 1 - 合計) }
}

/** 訓練：語料 → HFNGMF v1 位元組流 */
export function 訓練整句模型(句子列表: Iterable<string>, 選項: 訓練選項 = {}): 訓練結果 {
  const 開始 = performance.now()
  const 詞表上限 = 選項.詞表上限 ?? 20000
  const 熱區 = 選項.熱區 ?? 256
  const 倍頻程 = 選項.倍頻程 ?? 24
  const 二元保留 = 選項.二元保留 ?? 48
  const 三元保留 = 選項.三元保留 ?? 16
  const 折扣 = 選項.折扣 ?? 0.5
  const 三元最小頻數 = 選項.三元最小頻數 ?? 2
  const 平滑 = 選項.一元平滑 ?? 0.4

  const 句子數組: string[] = []
  for (const 句 of 句子列表) if (句.trim()) 句子數組.push(句.trim())

  const 計 = 統計(句子數組)

  // 詞表：UNK / BOS / EOS 之後按一元頻數降序
  const 排序 = [...計.一元.entries()]
    .filter(([cp]) => cp !== CP_EOS)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 詞表上限 - 3)
    .map(([cp]) => cp)
  const 詞表 = [0, CP_BOS, CP_EOS, ...排序]
  const cp轉id表 = new Map<number, number>()
  詞表.forEach((cp, id) => cp轉id表.set(cp, id))
  const 查id = (cp: number): number | undefined => cp轉id表.get(cp)

  // 一元概率：加性平滑，未登録碼點喫 UNK 桶
  const 一元 = new Float64Array(詞表.length)
  const 詞表内字數 = 詞表.length - 3
  const 分母 = 計.總計 + 平滑 * (詞表内字數 + 1)
  for (let id = 0; id < 詞表.length; id++) {
    const cp = 詞表[id] as number
    const 次 = id === 0 ? 0 : (計.一元.get(cp) ?? 0)
    一元[id] = (次 + 平滑) / 分母
  }

  // 二元行
  const 二元行 = new Map<number, 行内容>()
  for (const [prev, 次數] of 計.二元) {
    if (prev === CP_BOS) continue
    const prevId = 查id(prev)
    if (prevId === undefined) continue
    const 行 = 折算行(次數, 計.二元總.get(prev) ?? 0, 折扣, 二元保留, 1, 查id)
    if (行) 二元行.set(prevId, 行)
  }

  // 三元行
  const 三元行 = new Map<number, 行内容>()
  for (const [鍵, 次數] of 計.三元) {
    const b = 鍵 % 0x10000
    const a = (鍵 - b) / 0x10000
    const aId = 查id(a)
    const bId = 查id(b)
    if (aId === undefined || bId === undefined) continue
    const 行 = 折算行(次數, 計.三元總.get(鍵) ?? 0, 折扣, 三元保留, 三元最小頻數, 查id)
    if (行) 三元行.set(aId * 0x10000 + bId, 行)
  }

  const 參數: 模型寫入參數 = {
    詞表,
    一元,
    二元行,
    三元行,
    熱區: Math.min(熱區, Math.min(詞表.length, 4096)),
    倍頻程,
    構建標識: 選項.標識 ?? 'hime-sentence',
    元數據: JSON.stringify({
      format: 'HFNGMF v1',
      kind: 'sentence-ngram',
      order: 3,
      vocab: 詞表.length,
      sentences: 句子數組.length,
      tokens: 計.總計,
      discount: 折扣,
      trained_at: new Date().toISOString(),
    }),
  }
  const 字節 = 寫入模型(參數)

  return {
    字節,
    統計: {
      句數: 句子數組.length,
      字數: 計.總計,
      詞表: 詞表.length,
      二元行: 二元行.size,
      三元行: 三元行.size,
      訓練毫秒: Math.round(performance.now() - 開始),
    },
  }
}
