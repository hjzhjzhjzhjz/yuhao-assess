/**
 * 码表分层指标总览（MetricTable）
 *
 * 对齐 chaifen.app 的 MetricTable 口径：
 * - 前 N / 全部行显示计数；「加权」行显示字频加权占比。
 * - 效率：各码长字数；「合计」为离散总体选重数（加权行为选重率）。
 * - 离散：按实际码长拆分的选重词数（加权行为选重率）。
 * - 手感：同手 / 大跨 / 小跨 / 干扰 / 错手 / 三连按相邻键对命中次数计；
 *   「加权」行按字频加权的键对占比。
 * - 当量：Σ(字频 × 各相邻键对当量) / Σ(字频 × 键对数)，未命中当量表记 0。
 *
 * 码长不计选重数字与上屏符；实际键串计入选重键，不计上屏空格。
 * 同码首选优先采用码表 N 选标记；整组都没有 N 选标记时按字频最高者兜底。
 */
import type { 碼表型别 } from '../types'
import type { 選重鍵表型别 } from '../types/scheme'
import { 默認選重鍵表 } from '../types/scheme'
import { 取鍵對當量, 規範鍵位 } from '../utils/equivKey'
import { 取鍵位信息 } from '../utils/keyboardLayout'
import { 判定差手感 } from './fingeringDiagnosisService'
import { 替換選重鍵 } from './speedEquivalentService'

export type 指標表類型 = '一字全碼' | '多字全碼' | '一字簡碼'
export type 指標分組 = '效率' | '離散' | '手感'
export type 手感指標 = '同手' | '大跨' | '小跨' | '干擾' | '錯手' | '三連'

export const 手感指標列表: readonly 手感指標[] = ['同手', '大跨', '小跨', '干擾', '錯手', '三連']

export const 單字分層 = [300, 500, 1500, 3000, 4500, 6000] as const
export const 多字分層 = [2000, 5000, 10000, 20000, 40000, 60000] as const

export function 按類型取分層(類型: 指標表類型): readonly number[] {
  return 類型 === '多字全碼' ? 多字分層 : 單字分層
}

export interface 指標單位項 {
  文本: string
  原始編碼: string
  編碼: string
  頻率: number
  碼長: number
  選重位次: number
  是選重: boolean
  首選文本?: string
  手感類别: 手感指標[]
  當量鍵對: Array<{ 鍵對: string; 當量: number }>
}

export interface 分層指標快照 {
  名稱: string
  數量: number
  總頻率: number
  效率數量: number[]
  效率占比: number[]
  加權碼長: number
  離散數量: number[]
  離散占比: number[]
  選重詞數: number
  選重率: number
  手感次數: Record<手感指標, number>
  手感占比: Record<手感指標, number>
  當量: number | null
}

export interface 分層指標表 {
  類型: 指標表類型
  最大碼長: number
  單位項: 指標單位項[]
  層級: 分層指標快照[]
  加權: 分層指標快照
}

export interface 分層指標選項 {
  類型: 指標表類型
  碼表: 碼表型别
  字頻: Record<string, number>
  當量表: Record<string, number>
  選重鍵表?: 選重鍵表型别
  層級列表?: readonly number[]
}

interface 累加器 {
  數量: number
  總頻率: number
  加權碼長和: number
  效率數量: number[]
  效率頻率: number[]
  離散數量: number[]
  離散頻率: number[]
  選重詞數: number
  選重頻率: number
  手感次數: Record<手感指標, number>
  手感頻率次數: Record<手感指標, number>
  總鍵對頻率: number
  當量加權和: number
  當量鍵對頻率: number
}

function 空手感次數(): Record<手感指標, number> {
  return { 同手: 0, 大跨: 0, 小跨: 0, 干擾: 0, 錯手: 0, 三連: 0 }
}

function 解析單位(
  文本: string,
  原始編碼: string,
  頻率: number,
  當量表: Record<string, number>,
  選重鍵表: 選重鍵表型别
): 指標單位項 | null {
  if (頻率 <= 0 || !原始編碼) return null
  if (文本.length === 1 && !/[\u3400-\u9fff]/u.test(文本)) return null

  const 去上屏符 = 原始編碼.replace(/_+$/, '')
  const 純編碼 = 去上屏符.replace(/[0-9]+$/, '')
  if (!純編碼) return null
  const 實際鍵串 = 規範鍵位(替換選重鍵(去上屏符, 選重鍵表))
  const 選重匹配 = /[0-9]+$/.exec(去上屏符)
  const 選重位次 = 選重匹配 ? Number(選重匹配[0]) : 1
  const 手感類别 = new Set<手感指標>()
  const 當量鍵對: 指標單位項['當量鍵對'] = []

  for (let 位 = 0; 位 + 1 < 實際鍵串.length; 位++) {
    const 鍵對 = 實際鍵串.slice(位, 位 + 2)
    const 甲 = 取鍵位信息(鍵對[0] ?? '')
    const 乙 = 取鍵位信息(鍵對[1] ?? '')
    if (甲 && 乙 && 甲.手别 === 乙.手别 && 甲.手别 !== '拇指') 手感類别.add('同手')
    for (const 類别 of 判定差手感(鍵對)) 手感類别.add(類别)
    if (位 + 2 < 實際鍵串.length) {
      const 丙 = 取鍵位信息(實際鍵串[位 + 2] ?? '')
      if (甲 && 乙 && 丙 && 甲.手指 === 乙.手指 && 乙.手指 === 丙.手指 && 甲.手别 !== '拇指') {
        手感類别.add('三連')
      }
    }
    const 當量 = 取鍵對當量(當量表, 鍵對[0] ?? '', 鍵對[1] ?? '') ?? 0
    當量鍵對.push({ 鍵對, 當量 })
  }

  return {
    文本,
    原始編碼,
    編碼: 實際鍵串,
    頻率,
    碼長: 純編碼.length,
    選重位次,
    是選重: false,
    手感類别: [...手感類别],
    當量鍵對,
  }
}

function 新建累加器(最大碼長: number): 累加器 {
  return {
    數量: 0,
    總頻率: 0,
    加權碼長和: 0,
    效率數量: Array(最大碼長).fill(0),
    效率頻率: Array(最大碼長).fill(0),
    離散數量: Array(最大碼長).fill(0),
    離散頻率: Array(最大碼長).fill(0),
    選重詞數: 0,
    選重頻率: 0,
    手感次數: 空手感次數(),
    手感頻率次數: 空手感次數(),
    總鍵對頻率: 0,
    當量加權和: 0,
    當量鍵對頻率: 0,
  }
}

function 累加單位(累加: 累加器, 單位: 指標單位項, 最大碼長: number): void {
  const 碼長 = Math.min(單位.碼長, 最大碼長)
  if (碼長 < 1) return
  累加.數量++
  累加.總頻率 += 單位.頻率
  累加.加權碼長和 += 單位.頻率 * 單位.碼長
  累加.效率數量[碼長 - 1] = (累加.效率數量[碼長 - 1] ?? 0) + 1
  累加.效率頻率[碼長 - 1] = (累加.效率頻率[碼長 - 1] ?? 0) + 單位.頻率

  if (單位.是選重) {
    累加.選重詞數++
    累加.選重頻率 += 單位.頻率
    累加.離散數量[碼長 - 1] = (累加.離散數量[碼長 - 1] ?? 0) + 1
    累加.離散頻率[碼長 - 1] = (累加.離散頻率[碼長 - 1] ?? 0) + 單位.頻率
  }

  const 鍵對數 = Math.max(0, 單位.編碼.length - 1)
  累加.總鍵對頻率 += 單位.頻率 * 鍵對數
  for (const 類别 of 單位.手感類别) {
    // 同手按相邻键对次数计；其余按该字词内命中的键对次数计。
    const 次數 = 類别 === '同手' ? 同手鍵對數(單位.編碼) : 手感命中次數(單位.編碼, 類别)
    累加.手感次數[類别] += 次數
    累加.手感頻率次數[類别] += 單位.頻率 * 次數
  }
  for (const { 當量 } of 單位.當量鍵對) {
    累加.當量加權和 += 單位.頻率 * 當量
    累加.當量鍵對頻率 += 單位.頻率
  }
}

function 同手鍵對數(編碼: string): number {
  let 次數 = 0
  for (let 位 = 0; 位 + 1 < 編碼.length; 位++) {
    const 甲 = 取鍵位信息(編碼[位] ?? '')
    const 乙 = 取鍵位信息(編碼[位 + 1] ?? '')
    if (甲 && 乙 && 甲.手别 === 乙.手别 && 甲.手别 !== '拇指') 次數++
  }
  return 次數
}

function 手感命中次數(編碼: string, 類别: 手感指標): number {
  let 次數 = 0
  if (類别 === '三連') {
    for (let 位 = 0; 位 + 2 < 編碼.length; 位++) {
      const 甲 = 取鍵位信息(編碼[位] ?? '')
      const 乙 = 取鍵位信息(編碼[位 + 1] ?? '')
      const 丙 = 取鍵位信息(編碼[位 + 2] ?? '')
      if (甲 && 乙 && 丙 && 甲.手指 === 乙.手指 && 乙.手指 === 丙.手指 && 甲.手别 !== '拇指') {
        次數++
      }
    }
    return 次數
  }
  for (let 位 = 0; 位 + 1 < 編碼.length; 位++) {
    if (判定差手感(編碼.slice(位, 位 + 2)).includes(類别 as '大跨' | '小跨' | '干擾' | '錯手'))
      次數++
  }
  return 次數
}

function 取快照(名稱: string, 累加: 累加器): 分層指標快照 {
  const 總頻率 = 累加.總頻率
  const 手感占比 = {} as Record<手感指標, number>
  for (const 類别 of 手感指標列表) {
    手感占比[類别] = 累加.總鍵對頻率 > 0 ? (累加.手感頻率次數[類别] ?? 0) / 累加.總鍵對頻率 : 0
  }
  return {
    名稱,
    數量: 累加.數量,
    總頻率,
    效率數量: [...累加.效率數量],
    效率占比: 累加.效率頻率.map(頻率 => (總頻率 > 0 ? 頻率 / 總頻率 : 0)),
    加權碼長: 總頻率 > 0 ? 累加.加權碼長和 / 總頻率 : 0,
    離散數量: [...累加.離散數量],
    離散占比: 累加.離散頻率.map(頻率 => (總頻率 > 0 ? 頻率 / 總頻率 : 0)),
    選重詞數: 累加.選重詞數,
    選重率: 總頻率 > 0 ? 累加.選重頻率 / 總頻率 : 0,
    手感次數: { ...累加.手感次數 },
    手感占比,
    當量: 累加.當量鍵對頻率 > 0 ? 累加.當量加權和 / 累加.當量鍵對頻率 : null,
  }
}

export function 計算分層指標表(選項: 分層指標選項): 分層指標表 {
  const { 類型, 碼表, 字頻, 當量表, 選重鍵表 = 默認選重鍵表, 層級列表 = 按類型取分層(類型) } = 選項
  const 單位: 指標單位項[] = []
  for (const [文本, 編碼組] of 碼表) {
    if (類型 === '多字全碼' && 文本.length <= 1) continue
    if (類型 !== '多字全碼' && 文本.length !== 1) continue
    const 原始編碼 = 編碼組?.[0]
    if (!原始編碼) continue
    const 項 = 解析單位(文本, 原始編碼, 字頻[文本] ?? 0, 當量表, 選重鍵表)
    if (項) 單位.push(項)
  }

  const 同碼組 = new Map<string, 指標單位項[]>()
  for (const 項 of 單位) {
    const 鍵 = 規範鍵位(項.原始編碼.replace(/_+$/, '').replace(/[0-9]+$/, ''))
    const 組 = 同碼組.get(鍵)
    if (組) 組.push(項)
    else 同碼組.set(鍵, [項])
  }
  for (const 組 of 同碼組.values()) {
    if (組.length < 2) continue
    const 有顯式選重 = 組.some(項 => 項.選重位次 > 1)
    if (有顯式選重) {
      for (const 項 of 組) 項.是選重 = 項.選重位次 > 1
    } else {
      const 首選 = [...組].sort((甲, 乙) => 乙.頻率 - 甲.頻率 || 甲.文本.localeCompare(乙.文本))[0]
      for (const 項 of 組) {
        項.是選重 = 項 !== 首選
        項.首選文本 = 首選?.文本
      }
    }
  }

  單位.sort((甲, 乙) => 乙.頻率 - 甲.頻率 || 甲.文本.localeCompare(乙.文本, 'zh-CN'))
  const 最大碼長 = 單位.reduce((最大, 項) => Math.max(最大, 項.碼長), 1)
  const 累加 = 新建累加器(最大碼長)
  const 層級: 分層指標快照[] = []
  const 邊界 = [...new Set(層級列表.filter(n => Number.isFinite(n) && n > 0))].sort(
    (甲, 乙) => 甲 - 乙
  )
  let 邊界序 = 0

  for (let 序 = 0; 序 < 單位.length; 序++) {
    const 項 = 單位[序]
    if (!項) continue
    累加單位(累加, 項, 最大碼長)
    const 數量 = 序 + 1
    while (邊界序 < 邊界.length && (邊界[邊界序] ?? 0) <= 數量) {
      const n = 邊界[邊界序] ?? 0
      邊界序++
      if (n < 單位.length) 層級.push(取快照(`前 ${n}`, 累加))
    }
  }

  const 全部 = 取快照('全部', 累加)
  const 加權 = 取快照('加權', 累加)
  層級.push(全部, 加權)
  return { 類型, 最大碼長, 單位項: 單位, 層級, 加權 }
}

function 取層級單位(表: 分層指標表, 名稱: string): 指標單位項[] {
  if (名稱 === '全部' || 名稱 === '加權') return 表.單位項
  const 匹配 = /^前 (\d+)$/.exec(名稱)
  return 匹配 ? 表.單位項.slice(0, Number(匹配[1])) : []
}

export function 生成指標明細(
  表: 分層指標表,
  層級名稱: string,
  分組: 指標分組,
  子列: number | 手感指標
): 指標單位項[] {
  const 單位 = 取層級單位(表, 層級名稱)
  if (分組 === '效率') return 子列 === 0 ? 單位 : 單位.filter(項 => 項.碼長 === 子列)
  if (分組 === '離散')
    return 子列 === 0
      ? 單位.filter(項 => 項.是選重)
      : 單位.filter(項 => 項.是選重 && 項.碼長 === 子列)
  return 單位.filter(項 => 項.手感類别.includes(子列 as 手感指標))
}

export interface 當量明細行 {
  文本: string
  編碼: string
  頻率: number
  鍵對: string
  當量: number
}

export function 生成當量明細(表: 分層指標表, 層級名稱: string): 當量明細行[] {
  const 行: 當量明細行[] = []
  for (const 項 of 取層級單位(表, 層級名稱)) {
    for (const { 鍵對, 當量 } of 項.當量鍵對) {
      行.push({ 文本: 項.文本, 編碼: 項.編碼, 頻率: 項.頻率, 鍵對, 當量 })
    }
  }
  return 行.sort((甲, 乙) => 乙.頻率 - 甲.頻率 || 甲.文本.localeCompare(乙.文本, 'zh-CN'))
}

/**
 * 從單字全碼與詞頻，按字源 2.0 構詞規則推導多字全碼（供方案本身無詞碼時使用）。
 *
 * 規則（chai-system-dev/examples/ziyuan.yaml）：
 * - 二字詞 AaAbBaBb：前兩字各取前 2 鍵
 * - 三字詞 AaBaCaCb：前兩字各取首鍵，第三字取前 2 鍵
 * - 四～十字詞 AaBaCaZa：前三字各取首鍵，末字取首鍵
 *
 * 同碼詞按詞頻降序分配 N 選（末尾追加位次數字，交由解析單位替換爲選重鍵）。
 */
export function 推導詞語全碼表(單字全碼表: 碼表型别, 詞頻: Record<string, number>): 碼表型别 {
  const 結果: 碼表型别 = new Map()
  const 取碼 = (字: string, 鍵數: number): string => {
    const 原始 = 單字全碼表.get(字)?.[0] ?? ''
    return 原始
      .replace(/_+$/, '')
      .replace(/[0-9]+$/, '')
      .slice(0, 鍵數)
  }
  const 詞條 = Object.entries(詞頻)
    .filter(([詞, 頻]) => 頻 > 0 && [...詞].length >= 2)
    .sort(([甲, 頻甲], [乙, 頻乙]) => 頻乙 - 頻甲 || 甲.localeCompare(乙, 'zh-CN'))

  const 同碼計數 = new Map<string, number>()
  for (const [詞] of 詞條) {
    const 字 = [...詞]
    let 編碼 = ''
    if (字.length === 2) {
      編碼 = 取碼(字[0] ?? '', 2) + 取碼(字[1] ?? '', 2)
    } else if (字.length === 3) {
      編碼 = 取碼(字[0] ?? '', 1) + 取碼(字[1] ?? '', 1) + 取碼(字[2] ?? '', 2)
    } else if (字.length <= 10) {
      編碼 = [字[0], 字[1], 字[2], 字[字.length - 1]].map(字符 => 取碼(字符 ?? '', 1)).join('')
    }
    // 任一字的碼缺失則跳過該詞，避免以短碼冒充完整詞碼
    if (編碼.length < 4) continue
    const 位次 = (同碼計數.get(編碼) ?? 0) + 1
    同碼計數.set(編碼, 位次)
    結果.set(詞, [位次 > 1 ? `${編碼}${位次}` : 編碼])
  }
  return 結果
}
