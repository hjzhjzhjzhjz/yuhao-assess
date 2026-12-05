/**
 * 形碼整句引擎：裝配 + 句準率測評
 *
 * 模型是内置的緊湊 HFNGMF v1（由 `scripts/生成整句模型.mts` 從 5 萬句語料訓練），
 * 詞圖由當前載入的碼表 + 字頻/詞頻建成，兩者一起交給 beam 解碼器。
 * 對外只暴露「整句逐字全碼連打」的句準率評估——這是整句測評頁唯一要用的能力。
 */

import type { 處理後的碼表結果介面 } from '../../types'
import { 取鍵對當量 } from '../../utils/equivKey'
import { 公開路徑 } from '../../utils/publicPath'
import { 讓出主線程 } from '../../utils/yieldToMain'
import { type 整句候選, 整句解碼器 } from './decoder'
import { 整句語言模型 } from './hfngmf'
import type { 詞圖邊 } from './lexicon'
import { 整句詞圖 } from './lexicon'

export type { 整句候選 } from './decoder'
export { 整句解碼器 } from './decoder'
export type { 模型信息介面 } from './hfngmf'
export { 整句語言模型, 模型讀取錯誤 } from './hfngmf'
export type { 詞圖邊 } from './lexicon'
export { 整句詞圖 } from './lexicon'

/** 内置模型路徑（相對站點根） */
export const 内置模型文件 = '/data/sentence-ngram-small.hng'

let 模型緩存: Promise<整句語言模型> | null = null

/** 按需加載内置整句模型（模塊級緩存，多頁共用一次下載） */
export function 加載内置整句模型(): Promise<整句語言模型> {
  if (!模型緩存) {
    模型緩存 = (async () => {
      const 響應 = await fetch(公開路徑(内置模型文件))
      if (!響應.ok) throw new Error(`整句模型加載失敗：HTTP ${響應.status}`)
      const 緩衝 = await 響應.arrayBuffer()
      return 整句語言模型.讀取(new Uint8Array(緩衝))
    })()
    模型緩存.catch(() => {
      模型緩存 = null
    })
  }
  return 模型緩存
}

export interface 整句引擎 {
  模型: 整句語言模型
  詞圖: 整句詞圖
  解碼器: 整句解碼器
}

/** 由碼表建引擎；詞圖按字頻/詞頻排序，同碼首選落在常用字 */
export function 建立整句引擎(
  模型: 整句語言模型,
  碼表: 處理後的碼表結果介面,
  字頻?: Record<string, number>,
  詞頻?: Record<string, number>
): 整句引擎 {
  const 詞圖 = 整句詞圖.由碼表(碼表.全碼表, 碼表.詞語全碼加選重鍵表, 詞頻, 字頻)
  return { 模型, 詞圖, 解碼器: new 整句解碼器(模型, 詞圖) }
}

/**
 * 逐字全碼分段：每字一段，段内即這個字的全碼
 *
 * 分段而不是直接拼成字符串，是爲了算「字内當量」——字間那一對鍵
 * （上一字末碼 → 下一字首碼）要能單獨拎出來，才是字間過渡成本。
 */
export function 取逐字全碼分段(句: string, 碼表: 處理後的碼表結果介面): string[] | null {
  const 段: string[] = []
  for (const 字 of 句) {
    const 組 = 碼表.全碼表.get(字)
    const 原 = 組?.[0]
    if (!原) return null
    const 純 = 原.replace(/[0-9]+$/, '').replace(/_+$/, '')
    if (!純) return null
    段.push(純)
  }
  return 段.length > 0 ? 段 : null
}

/** 逐字全碼連打的鍵流（與 Hime 評測口徑一致，不含上屏與選重鍵） */
export function 取逐字全碼(句: string, 碼表: 處理後的碼表結果介面): string | null {
  const 段 = 取逐字全碼分段(句, 碼表)
  return 段 ? 段.join('') : null
}

/**
 * 逐字首選串：每字打全碼、直接按該碼首選上屏，完全不經語言模型。
 *
 * 這是 AutoRime（Litles）跟打模擬的口徑——它把 mapping_table 裏每字的碼逐字餵給
 * 真實 Rime，敲一下「1」上屏首選，再統計「完全準確率 / 綜合準確率」。
 * 放在本頁當基線：它只反映碼表與詞庫的首選排序，與上方整句解碼的差額就是模型的作用。
 * 同碼下優先取單字邊：那個碼位是給單字打的，詞邊搶首位不是用户會遇到的情形。
 */
export function 取逐字首選(段: string[], 詞圖: 整句詞圖): string | null {
  let 結果 = ''
  for (const 一 of 段) {
    const 邊組 = 詞圖.取邊(一)
    if (!邊組?.length) return null
    let 取: 詞圖邊 = 邊組[0] as 詞圖邊
    for (const 邊 of 邊組) {
      const 是單字 = [...邊.文本].length === 1
      const 現爲單字 = [...取.文本].length === 1
      if (是單字 && (!現爲單字 || 邊.名次 < 取.名次)) 取 = 邊
    }
    結果 += 取.文本
  }
  return 結果 ? 結果 : null
}

/** 字符級編輯距離：句準率只看整句對不對，這個看錯了幾個字 */
function 編輯距離(甲: string, 乙: string): number {
  const 甲字 = [...甲]
  const 乙字 = [...乙]
  if (!甲字.length) return 乙字.length
  if (!乙字.length) return 甲字.length
  let 上一行 = Array.from({ length: 乙字.length + 1 }, (_, i) => i)
  let 當前行 = new Array<number>(乙字.length + 1)
  for (let i = 1; i <= 甲字.length; i++) {
    當前行[0] = i
    for (let j = 1; j <= 乙字.length; j++) {
      const 同行 = 甲字[i - 1] === 乙字[j - 1] ? 0 : 1
      const 替換 = (上一行[j - 1] ?? 0) + 同行
      當前行[j] = Math.min((上一行[j] ?? 0) + 1, (當前行[j - 1] ?? 0) + 1, 替換)
    }
    const 臨時 = 上一行
    上一行 = 當前行
    當前行 = 臨時
  }
  return 上一行[乙字.length] ?? 乙字.length
}

/** 錯型分解：甲 = 解碼首選，乙 = 原句 */
export interface 錯型分解 {
  /** 換成了别的字 */
  替換: number
  /** 首選漏掉的字（原句有、首選没有） */
  删除: number
  /** 首選多出的字（原句没有、首選有） */
  插入: number
}

/**
 * 最優對齊路徑上的錯型分解，與 編輯距離() 同一套代價（各 1）
 *
 * 爲什麽要拆：整句引擎最典型的失敗是「漏一個字，後面全部錯位」，
 * 這種情形在「字錯 8」裏和「打錯 8 個字」長得一樣，但對策完全相反。
 * 口徑照 jiwer / FunASR 的 CER：S/D/I 相對「參考（原句）」計。
 */
function 對齊分解(甲: string, 乙: string): 錯型分解 {
  const 甲字 = [...甲]
  const 乙字 = [...乙]
  const m = 甲字.length
  const n = 乙字.length
  const 宽 = n + 1
  // 回溯要全表；句子只有幾十個字，一張 Uint16Array 足够，不必 Hirschberg
  const 表 = new Uint16Array((m + 1) * 宽)
  for (let j = 0; j <= n; j++) 表[j] = j
  for (let i = 1; i <= m; i++) {
    表[i * 宽] = i
    for (let j = 1; j <= n; j++) {
      const 斜 = (表[(i - 1) * 宽 + j - 1] ?? 0) + (甲字[i - 1] === 乙字[j - 1] ? 0 : 1)
      const 上 = (表[(i - 1) * 宽 + j] ?? 0) + 1
      const 左 = (表[i * 宽 + j - 1] ?? 0) + 1
      表[i * 宽 + j] = Math.min(斜, 上, 左)
    }
  }

  const 分解: 錯型分解 = { 替換: 0, 删除: 0, 插入: 0 }
  let i = m
  let j = n
  while (i > 0 || j > 0) {
    const 當前 = 表[i * 宽 + j] ?? 0
    // 優先走匹配，再替換、再插入、最後删除：同樣距離下路徑固定，結果可復現
    if (i > 0 && j > 0 && 甲字[i - 1] === 乙字[j - 1] && 當前 === 表[(i - 1) * 宽 + j - 1]) {
      i -= 1
      j -= 1
      continue
    }
    if (i > 0 && j > 0 && 當前 === (表[(i - 1) * 宽 + j - 1] ?? 0) + 1) {
      分解.替換 += 1
      i -= 1
      j -= 1
      continue
    }
    if (i > 0 && 當前 === (表[(i - 1) * 宽 + j] ?? 0) + 1) {
      分解.插入 += 1
      i -= 1
      continue
    }
    分解.删除 += 1
    j -= 1
  }
  return 分解
}

/**
 * Wilson 95% 置信區間（百分數）
 *
 * 500 句報 100% 的下界只有 99.2%，5 萬句才是 99.9% 起——
 * 不給區間，小樣本的「全對」會被當成和全量同一個結論。
 */
function 威爾遜區間(成功: number, 總數: number): [number, number] {
  if (總數 <= 0) return [0, 0]
  const n = 總數
  const p = 成功 / n
  const z = 1.96
  const 分母 = 1 + (z * z) / n
  const 中心 = p + (z * z) / (2 * n)
  const 半寬 = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (中心 - 半寬) / 分母) * 100, Math.min(1, (中心 + 半寬) / 分母) * 100]
}

/** 最近秩分位數：p95/p99 比平均值更能暴露長尾 */
function 分位數(樣本: number[], 比例: number): number {
  if (!樣本.length) return 0
  const 排序 = [...樣本].sort((甲, 乙) => 甲 - 乙)
  const 位 = Math.min(排序.length - 1, Math.max(0, Math.ceil(比例 * 排序.length) - 1))
  return 排序[位] ?? 0
}

/** 句長分桶：長句一旦退化，整句平均會被短句掩蓋掉 */
const 句長分桶名 = ['4–9 字', '10–15 字', '16–21 字', '22 字以上'] as const

function 取句長桶(字數: number): number {
  if (字數 <= 9) return 0
  if (字數 <= 15) return 1
  if (字數 <= 21) return 2
  return 3
}

/**
 * 提前上屏統計（對照虎符 hufu-ime-rust 萬句基準的三個數）
 *
 * 虎符跑的是真實輸入法行爲：逐鍵組句，前綴置信够了就立刻提交，錯字會一路留下去。
 * 本頁仍是一次性解碼，但解碼器已經給出每個碼長邊界的前綴證據（份額 = 該前綴佔
 * 全部候選的概率質量），用它可以復現同一組數：
 * - 覆蓋率：置信 ≥ 99.5% 的最長前綴字數 / 全句字數
 * - 次數：這些合格邊界的個數（逐鍵推進時每個邊界都是一次提交機會）
 * - 殘留碼長：最後還留在緩衝、要等空格上屏的鍵數
 */
export interface 提前上屏統計 {
  /** 參與統計的句數（受 提前上屏上限 限制） */
  句數: number
  /** 提前上屏的字數佔這些句總字數的比例，0–100 */
  覆蓋率: number
  /** 每句平均提交次數 */
  次數均: number
  /** 句末平均殘留鍵數 */
  殘留均: number
  /** 提前提交出去的字數 */
  上屏字數: number
  /** 其中與原句不符的字數——這部分錯誤會累積到整句 */
  錯上屏字數: number
  /** 提前上屏的字有多準，0–100 */
  上屏準確率: number
  /** 這些句子的總字數（覆蓋率的分母） */
  字總數: number
}

/** 逐鍵延遲：按真人節奏一個鍵一個鍵地打，看每次組句要多久 */
export interface 逐鍵延遲結果 {
  /** 實際測到的句數 */
  句數: number
  /** 總鍵數 */
  鍵數: number
  均: number
  p50: number
  p95: number
  p99: number
  最大: number
  /** 超過 30ms 的鍵數（肉眼看得出卡頓的量級） */
  超30: number
  /** 超過 100ms 的鍵數 */
  超100: number
  /** 按句内位置三等分：長句尾部是否更慢 */
  分段: { 名稱: string; 鍵數: number; 均: number; p95: number }[]
  已中止: boolean
}

/** 逐字首選基線（AutoRime 口徑）：每字全碼、直接上屏首選，不經模型 */
export interface 逐字首選統計 {
  句數: number
  /** 原句逐字都等於該碼首選的句子比例，0–100（對應 AutoRime 的「完全準確率」） */
  句準率: number
  /** 同上但按字算，0–100（對應 AutoRime 的「綜合準確率」） */
  字準率: number
}

/** 當量對比：同一條逐字全碼鍵流，只算字内 vs 連起來算 */
export interface 當量對比 {
  /** 字内當量：每個字自己的碼内部相鄰鍵對的平均當量（與「速度當量」頁同源） */
  單字均: number
  /** 整句當量：把字碼首尾相連，跨字那一對也算進去 */
  連續均: number
  /** 跨字當量：只看「上一字末碼 → 下一字首碼」這一對的平均值 */
  跨字均: number
  字内對數: number
  跨字對數: number
}

export interface 句準結果 {
  /** 參與解碼的句子數（已排除缺字句） */
  句數: number
  首準: number
  /** 原句排第一的比例，0–100 */
  首準率: number
  /** 句準率的 Wilson 95% 置信區間（百分數） */
  置信區間: [number, number]
  /** 首選與原句逐字比對的準確率，0–100：錯一句話不再一律算 0 */
  字準率: number
  錯字數: number
  字總數: number
  /** 錯字構成：替換 / 删除（漏字）/ 插入（多字），三者之和等於 錯字數 */
  錯誤分解: 錯型分解
  /** 平均名次；没排進候選的按 6 計 */
  平均名次: number
  /** 每句解碼耗時（毫秒） */
  耗時: { 均: number; p50: number; p95: number; p99: number; 最大: number }
  /** 按原句字數分桶，空桶已剔除 */
  句長分桶: { 名稱: string; 句數: number; 首準: number; 字準率: number }[]
  /** 提前上屏三指標；一句都没算到時爲 null */
  提前上屏: 提前上屏統計 | null
  /** 字内 / 整句當量對比；没傳當量表時爲 null */
  當量對比: 當量對比 | null
  /** 平均碼長：逐字全碼鍵數 ÷ 字數，不含選重與上屏鍵（與 AutoRime 同一口徑） */
  平均碼長: number
  /** 逐字首選基線；没傳詞圖時爲 null */
  逐字首選: 逐字首選統計 | null
  /** 碼表拼不出全碼、整句跳過的句數 */
  缺字句: number
  /** 原句 → 名次（1 起；没排進候選記 6） */
  名次表: Map<string, number>
  /** 没排第一的例句（最多 30 條） */
  錯例: {
    句子: string
    碼: string
    首選: string
    名次: number
    字錯: number
    錯型: 錯型分解
  }[]
  /** 用户中途按了停止：此時各項統計只含已解碼的那部分句子 */
  已中止: boolean
}

export interface 句準選項 {
  /** 只測前 N 句，默認全部 */
  上限?: number
  /** 提前上屏統計只取前 N 句（開證據要多花約一成解碼時間），默認 1000 */
  提前上屏上限?: number
  /** 每跑多少毫秒讓出一次主線程，默認 40ms（約兩帧多，够穩又不至於太慢） */
  每片毫秒?: number
  /** 讓出時報告一次進度（完成句數 / 總句數） */
  回調?: (完成: number, 總數: number) => void
  /** 每片問一次是否該停：返回 true 就中止，保留已算完的部分結果 */
  應中止?: () => boolean
  /** 當量表（鍵對 → 當量）；給了才算「字内 / 整句當量」，缺省不算 */
  當量表?: Record<string, number>
  /** 詞圖：給了才算「逐字首選」基線（首選排序來自字頻），缺省不算 */
  詞圖?: 整句詞圖
}

/** 用真解碼器跑句準率：整句逐字全碼連打，看原句在候選裏排第幾 */
export async function 評估句準率(
  解碼器: 整句解碼器,
  碼表: 處理後的碼表結果介面,
  句子列: string[],
  選項: 句準選項 = {}
): Promise<句準結果> {
  const 總 = Math.min(選項.上限 ?? 句子列.length, 句子列.length)
  const 每片毫秒 = 選項.每片毫秒 ?? 40
  let 句數 = 0
  let 首準 = 0
  let 名次和 = 0
  let 錯字總數 = 0
  let 目標字總數 = 0
  /* 錯字構成：只對真錯了的句子跑對齊回溯，全對的句子没有可分解的東西 */
  const 錯誤分解: 錯型分解 = { 替換: 0, 删除: 0, 插入: 0 }
  let 缺字句 = 0
  let 已中止 = false
  /* 當量：同一條鍵流按兩種切法統計，差額就是字間過渡成本 */
  const 當量表 = 選項.當量表
  let 字内合計 = 0
  let 字内對數 = 0
  let 跨字合計 = 0
  let 跨字對數 = 0
  const 名次表 = new Map<string, number>()
  const 錯例: 句準結果['錯例'] = []
  const 耗時樣本: number[] = []
  /* 逐字首選基線：同一條鍵流，改成「每字敲完就看首選」，與上面的整句解碼共用分段 */
  const 詞圖 = 選項.詞圖
  let 首選句計 = 0
  let 首選句準 = 0
  let 首選字錯 = 0
  let 鍵數總 = 0
  const 分桶 = 句長分桶名.map(名稱 => ({ 名稱, 句數: 0, 首準: 0, 錯字: 0, 字數: 0 }))

  /* 按時間切片而不是按句數：不同碼表/句長下每句 0.1–3ms 都有可能，
     固定 60 句一批在這種 12 萬字碼表上就是一次 100ms 的長任務，頁面會頓。 */
  let 片開始 = performance.now()
  if (選項.應中止?.()) 已中止 = true

  /* 提前上屏：只在前 N 句上開證據（多花約一成解碼時間），够看出比例就够了 */
  const 提前上屏上限 = 選項.提前上屏上限 ?? 1000
  const 置信門檻 = 0.995
  let 提前句 = 0
  let 提前樣本字數 = 0
  let 提前上屏字 = 0
  let 提前次數 = 0
  let 提前殘留 = 0
  let 提前錯字 = 0

  for (let i = 0; i < 總 && !已中止; i++) {
    const 句 = (句子列[i] ?? '').trim()
    if (!句) continue
    const 段 = 取逐字全碼分段(句, 碼表)
    if (!段) {
      缺字句 += 1
      continue
    }
    const 碼 = 段.join('')
    鍵數總 += 碼.length

    if (詞圖) {
      const 首選串 = 取逐字首選(段, 詞圖)
      if (首選串 !== null) {
        首選句計 += 1
        if (首選串 === 句) 首選句準 += 1
        首選字錯 += 編輯距離(首選串, 句)
      }
    }

    if (當量表) {
      // 字内：每個字自己的碼内部相鄰鍵對
      for (const 一 of 段) {
        for (let k = 0; k < 一.length - 1; k++) {
          const 值 = 取鍵對當量(當量表, 一[k] ?? '', 一[k + 1] ?? '')
          if (值 !== undefined) {
            字内合計 += 值
            字内對數 += 1
          }
        }
      }
      // 跨字：上一字末碼 → 下一字首碼，整句連打時這一對真實存在
      for (let k = 0; k < 段.length - 1; k++) {
        const 前 = 段[k] ?? ''
        const 後 = 段[k + 1] ?? ''
        const 值 = 取鍵對當量(當量表, 前[前.length - 1] ?? '', 後[0] ?? '')
        if (值 !== undefined) {
          跨字合計 += 值
          跨字對數 += 1
        }
      }
    }

    const 起 = performance.now()
    let 候選: 整句候選[]
    if (提前句 < 提前上屏上限) {
      /* 這批句子順帶算提前上屏：解碼器本來就會給每個碼長邊界的前綴證據，
         份額够就是「這串碼到這裏已經没有别的解釋」，即輸入法此刻能提交的前綴。 */
      const 解 = 解碼器.解碼含證據(碼, '', true, true)
      候選 = 解.候選
      提前句 += 1
      提前樣本字數 += [...句].length
      let 最長長度 = 0
      let 最長字數 = 0
      let 最長文本 = ''
      for (const 前綴 of 解.證據.prefixes) {
        if (前綴.字數 <= 0 || 前綴.份額 < 置信門檻) continue
        提前次數 += 1
        if (前綴.原始長度 > 最長長度) {
          最長長度 = 前綴.原始長度
          最長字數 = 前綴.字數
          最長文本 = 前綴.文本
        }
      }
      if (最長字數 > 0) {
        提前上屏字 += 最長字數
        提前殘留 += 碼.length - 最長長度
        提前錯字 += 編輯距離(最長文本, [...句].slice(0, 最長字數).join(''))
      } else {
        提前殘留 += 碼.length
      }
    } else {
      候選 = 解碼器.解碼(碼, '', true, false)
    }
    const 耗時 = performance.now() - 起
    const 首選 = 候選[0]?.文本 ?? ''
    const 位 = 候選.findIndex(候 => 候.文本 === 句)
    句數 += 1
    耗時樣本.push(耗時)

    // 字準率按「首選 vs 原句」的編輯距離算，長句錯一兩個字不至於和整句崩掉同罪
    const 字數 = [...句].length
    const 錯字 = 編輯距離(首選, 句)
    錯字總數 += 錯字
    目標字總數 += 字數
    const 錯型: 錯型分解 = 錯字 > 0 ? 對齊分解(首選, 句) : { 替換: 0, 删除: 0, 插入: 0 }
    錯誤分解.替換 += 錯型.替換
    錯誤分解.删除 += 錯型.删除
    錯誤分解.插入 += 錯型.插入
    const 桶 = 分桶[取句長桶(字數)]
    if (桶) {
      桶.句數 += 1
      桶.錯字 += 錯字
      桶.字數 += 字數
    }
    // 没排進候選的記 6：比任何正常名次都差，又不至於把平均名次拉得太偏
    const 名次 = 位 < 0 ? 6 : 位 + 1
    名次和 += 名次
    名次表.set(句, 名次)
    if (位 === 0) {
      首準 += 1
      if (桶) 桶.首準 += 1
    }
    if (錯例.length < 30 && 位 !== 0) {
      錯例.push({ 句子: 句, 碼, 首選, 名次, 字錯: 錯字, 錯型 })
    }

    if (performance.now() - 片開始 >= 每片毫秒) {
      選項.回調?.(i + 1, 總)
      await 讓出主線程()
      if (選項.應中止?.()) {
        已中止 = true
        break
      }
      片開始 = performance.now()
    }
  }
  // 中止時不要把進度條補到 100%：停在真正算到的位置更誠實
  if (!已中止) 選項.回調?.(總, 總)

  return {
    句數,
    首準,
    首準率: 句數 > 0 ? (首準 / 句數) * 100 : 0,
    置信區間: 威爾遜區間(首準, 句數),
    字準率: 目標字總數 > 0 ? Math.max(0, 1 - 錯字總數 / 目標字總數) * 100 : 0,
    錯字數: 錯字總數,
    字總數: 目標字總數,
    錯誤分解,
    平均名次: 句數 > 0 ? 名次和 / 句數 : 0,
    耗時: {
      均: 句數 > 0 ? 耗時樣本.reduce((甲, 乙) => 甲 + 乙, 0) / 句數 : 0,
      p50: 分位數(耗時樣本, 0.5),
      p95: 分位數(耗時樣本, 0.95),
      p99: 分位數(耗時樣本, 0.99),
      最大: 耗時樣本.reduce((甲, 乙) => (乙 > 甲 ? 乙 : 甲), 0),
    },
    句長分桶: 分桶
      .filter(項 => 項.句數 > 0)
      .map(項 => ({
        名稱: 項.名稱,
        句數: 項.句數,
        首準: 項.首準,
        字準率: 項.字數 > 0 ? Math.max(0, 1 - 項.錯字 / 項.字數) * 100 : 0,
      })),
    缺字句,
    名次表,
    錯例,
    提前上屏:
      提前句 > 0
        ? {
            句數: 提前句,
            覆蓋率: 提前樣本字數 > 0 ? (提前上屏字 / 提前樣本字數) * 100 : 0,
            次數均: 提前次數 / 提前句,
            殘留均: 提前殘留 / 提前句,
            上屏字數: 提前上屏字,
            錯上屏字數: 提前錯字,
            上屏準確率: 提前上屏字 > 0 ? Math.max(0, 1 - 提前錯字 / 提前上屏字) * 100 : 0,
            字總數: 提前樣本字數,
          }
        : null,
    當量對比:
      字内對數 + 跨字對數 > 0
        ? {
            單字均: 字内對數 > 0 ? 字内合計 / 字内對數 : 0,
            連續均: (字内合計 + 跨字合計) / (字内對數 + 跨字對數),
            跨字均: 跨字對數 > 0 ? 跨字合計 / 跨字對數 : 0,
            字内對數,
            跨字對數,
          }
        : null,
    平均碼長: 目標字總數 > 0 ? 鍵數總 / 目標字總數 : 0,
    逐字首選:
      首選句計 > 0
        ? {
            句數: 首選句計,
            句準率: (首選句準 / 首選句計) * 100,
            字準率: 目標字總數 > 0 ? Math.max(0, 1 - 首選字錯 / 目標字總數) * 100 : 0,
          }
        : null,
    已中止,
  }
}

/** 句内三等分的段名 */
const 延遲段名 = ['句首 1/3', '句中 1/3', '句末 1/3'] as const

/**
 * 逐鍵延遲：模擬真人一鍵一鍵地打，記録每按一鍵後組句的耗時。
 *
 * 虎符（hufu-ime-rust）的 latency-100 基準就是這個口徑：100 句、80ms/鍵，
 * 報每鍵延遲的 p50/p95/p99 與 >30ms、>100ms 的鍵數。
 * 本頁没有增量解碼，每個鍵位都從頭解一次全前綴，數值偏保守（句尾更明顯），
 * 頁面脚注要寫明這一點，不能和虎符的增量解碼數字直接比較。
 */
export async function 評估逐鍵延遲(
  解碼器: 整句解碼器,
  碼表: 處理後的碼表結果介面,
  句子列: string[],
  選項: {
    句數上限?: number
    每片毫秒?: number
    回調?: (完成: number, 總數: number) => void
    應中止?: () => boolean
  } = {}
): Promise<逐鍵延遲結果> {
  const 上限 = Math.min(選項.句數上限 ?? 100, 句子列.length)
  const 每片毫秒 = 選項.每片毫秒 ?? 40
  const 樣本: number[] = []
  const 分段樣本: number[][] = [[], [], []]
  let 鍵數 = 0
  let 句計 = 0
  let 已中止 = false
  let 片開始 = performance.now()

  for (let i = 0; i < 上限; i++) {
    const 句 = (句子列[i] ?? '').trim()
    if (!句) continue
    const 碼 = 取逐字全碼(句, 碼表)
    if (!碼) continue
    句計 += 1
    const 總長 = 碼.length
    for (let k = 1; k <= 總長; k++) {
      const 起 = performance.now()
      解碼器.解碼(碼.slice(0, k), '', true, false)
      const 毫秒 = performance.now() - 起
      樣本.push(毫秒)
      鍵數 += 1
      const 段 = k / 總長 <= 1 / 3 ? 0 : k / 總長 <= 2 / 3 ? 1 : 2
      分段樣本[段]?.push(毫秒)
      if (performance.now() - 片開始 >= 每片毫秒) {
        選項.回調?.(i + 1, 上限)
        await 讓出主線程()
        if (選項.應中止?.()) {
          已中止 = true
          break
        }
        片開始 = performance.now()
      }
    }
    if (已中止) break
    選項.回調?.(i + 1, 上限)
  }
  if (!已中止) 選項.回調?.(上限, 上限)

  return {
    句數: 句計,
    鍵數,
    均: 樣本.length ? 樣本.reduce((甲, 乙) => 甲 + 乙, 0) / 樣本.length : 0,
    p50: 分位數(樣本, 0.5),
    p95: 分位數(樣本, 0.95),
    p99: 分位數(樣本, 0.99),
    最大: 樣本.reduce((甲, 乙) => (乙 > 甲 ? 乙 : 甲), 0),
    超30: 樣本.filter(值 => 值 > 30).length,
    超100: 樣本.filter(值 => 值 > 100).length,
    分段: 延遲段名
      .map((名稱, 段) => {
        const 列 = 分段樣本[段] ?? []
        return {
          名稱,
          鍵數: 列.length,
          均: 列.length ? 列.reduce((甲, 乙) => 甲 + 乙, 0) / 列.length : 0,
          p95: 分位數(列, 0.95),
        }
      })
      .filter(項 => 項.鍵數 > 0),
    已中止,
  }
}
