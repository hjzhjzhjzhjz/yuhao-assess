// 導入 Jotai atom
import { getDefaultStore } from 'jotai'
import type { CJK區塊數據型别, 字符集數據型别 } from '../atoms/charset'
import { CJK區塊數據原子狀態, 字符集數據原子狀態 } from '../atoms/charset'
import { 加載JSON數據文件 } from '../utils/data-loader'
import { 公開路徑 } from '../utils/publicPath'

// 加載字符集數據（使用 atom 全局緩存）
async function loadCharsetData(): Promise<void> {
  const store = getDefaultStore()
  const existing = store.get(字符集數據原子狀態)
  if (existing) return

  const data = await 加載JSON數據文件<字符集數據型别>('charsets.json')
  store.set(字符集數據原子狀態, data)
}

// 加載CJK區塊數據（使用 atom 全局緩存）
export async function loadCJKBlockData(): Promise<void> {
  const store = getDefaultStore()
  const existing = store.get(CJK區塊數據原子狀態)
  if (existing) return

  // cjkBlocks.json 在 settings 文件夹，不在 data 文件夹
  const response = await fetch(公開路徑('/settings/cjkBlocks.json'))
  const CJK區塊數據 = (await response.json()) as CJK區塊數據型别
  store.set(CJK區塊數據原子狀態, CJK區塊數據)
}

// 字符集檢查函數
export async function isInGB2312(char: string): Promise<boolean> {
  await loadCharsetData()
  const store = getDefaultStore()
  const charsetData = store.get(字符集數據原子狀態)
  return charsetData?.[char]?.is_gb2312 ?? false
}

export async function isInGuozi(char: string): Promise<boolean> {
  await loadCharsetData()
  const store = getDefaultStore()
  const charsetData = store.get(字符集數據原子狀態)
  return charsetData?.[char]?.is_guozi ?? false
}

export async function isInTonggui(char: string): Promise<boolean> {
  await loadCharsetData()
  const store = getDefaultStore()
  const charsetData = store.get(字符集數據原子狀態)
  return charsetData?.[char]?.is_tonggui ?? false
}

// CJK Unicode範圍檢查函數 - 使用 atom 獲取數據
//
// 效能：原實作每判斷一個字符都要 getDefaultStore() + 兩次 parseInt(..., 16)，
// 累積字符集（到CJK擴X）還會鏈式呼叫最多 11 個檢查器；10 萬字 × 14 個
// 字符集會産生數百萬次重複解析。這裏按 atom 數據引用緩存解析後的數值邊界，
// 判定結果與逐次 parseInt 完全一致（無效邊界 → NaN → 比較恆 false）。
type 區塊邊界 = { start: number; end: number }
let 區塊邊界快取來源: CJK區塊數據型别 | null = null
let 區塊邊界快取: Record<string, 區塊邊界> | null = null

function 取區塊邊界(): Record<string, 區塊邊界> | null {
  const 數據 = getDefaultStore().get(CJK區塊數據原子狀態)
  if (!數據) return null
  if (區塊邊界快取來源 === 數據 && 區塊邊界快取) return 區塊邊界快取
  const 邊界表: Record<string, 區塊邊界> = {}
  for (const [名稱, 區塊] of Object.entries(數據.blocks)) {
    if (區塊) 邊界表[名稱] = { start: parseInt(區塊.start, 16), end: parseInt(區塊.end, 16) }
  }
  區塊邊界快取來源 = 數據
  區塊邊界快取 = 邊界表
  return 邊界表
}

function 字符在區塊(char: string, 區塊名: string): boolean {
  const 邊界表 = 取區塊邊界()
  if (!邊界表) return false
  const codePoint = char.codePointAt(0)
  if (!codePoint) return false
  const 邊界 = 邊界表[區塊名]
  if (!邊界) return false
  return codePoint >= 邊界.start && codePoint <= 邊界.end
}

const CJK區塊鍵列表 = [
  'cjk_basic',
  'cjk_a',
  'cjk_b',
  'cjk_c',
  'cjk_d',
  'cjk_e',
  'cjk_f',
  'cjk_g',
  'cjk_h',
  'cjk_i',
  'cjk_j',
] as const

const CJK區塊名稱列表 = [
  'CJK基本',
  'CJK擴A',
  'CJK擴B',
  'CJK擴C',
  'CJK擴D',
  'CJK擴E',
  'CJK擴F',
  'CJK擴G',
  'CJK擴H',
  'CJK擴I',
  'CJK擴J',
] as const

type CJK區塊名稱 = (typeof CJK區塊名稱列表)[number]

const 建區塊檢查器 = (鍵: string) => (char: string) => 字符在區塊(char, 鍵)

/** 累積字符集「到CJK擴X」：基本區到擴X（共 上界序+1 個區塊）任一命中即算 */
const 建累積檢查器 = (上界序: number) => (char: string) => {
  const 邊界表 = 取區塊邊界()
  if (!邊界表) return false
  const codePoint = char.codePointAt(0)
  if (!codePoint) return false
  for (let i = 0; i <= 上界序; i++) {
    const 邊界 = 邊界表[CJK區塊鍵列表[i]!]
    if (邊界 && codePoint >= 邊界.start && codePoint <= 邊界.end) return true
  }
  return false
}

export const isInCJKToJ = 建累積檢查器(CJK區塊鍵列表.length - 1)

// 字符集檢查器映射
const 表列檢查器映射 = {
  GB2312: isInGB2312,
  通用規範: isInTonggui,
  常用國字: isInGuozi,
}

type 檢查器 = (char: string) => boolean

const 細胞漢字集檢查器映射 = {
  ...表列檢查器映射,
  ...(Object.fromEntries(
    CJK區塊名稱列表.map((名稱, i) => [名稱, 建區塊檢查器(CJK區塊鍵列表[i]!)])
  ) as Record<CJK區塊名稱, 檢查器>),
}

type 累積擴展名稱型别 = `到${Exclude<CJK區塊名稱, 'CJK基本'>}`

const 累積漢字集檢查器映射 = {
  ...表列檢查器映射,
  CJK基本: 細胞漢字集檢查器映射.CJK基本,
  ...(Object.fromEntries(
    CJK區塊名稱列表.slice(1).map((名稱, i) => [`到${名稱}`, 建累積檢查器(i + 1)])
  ) as Record<累積擴展名稱型别, 檢查器>),
}

export const 漢字集檢查器映射 = {
  ...細胞漢字集檢查器映射,
  ...累積漢字集檢查器映射,
}

/**
 * 細胞漢字集，指的是單獨的字符集，如 GB2312、CJK基本區、CJK擴展A區等。
 */
export type 細胞漢字集名稱型别 = keyof typeof 細胞漢字集檢查器映射
/**
 * 累積漢字集，指的是從CJK基本區開始，逐步累積擴展區的字符集，外加GB2312等。
 * 如 "GB2312"、"到CJK擴A區"、"到CJK擴B區" 等。
 */
export type 累積漢字集名稱型别 = keyof typeof 累積漢字集檢查器映射
/**
 * 包含所有字符集的聯合型别，既包括細胞漢字集，也包括累積漢字集。
 */
export type 漢字集名稱型别 = keyof typeof 漢字集檢查器映射

// 字符集信息
// TO DEPRECATE
export const charsetInfo: Record<漢字集名稱型别, { name: string; description: string }> = {
  GB2312: { name: 'GB2312', description: 'GB2312 簡體中文字符集' },
  通用規範: { name: '通用規範漢字表', description: '通用規範漢字表' },
  常用國字: { name: '常用國字', description: '常用國字標準字體表' },
  CJK基本: { name: 'CJK基本區', description: 'CJK統一漢字基本區' },
  CJK擴A: { name: 'CJK擴展A區', description: 'CJK統一漢字擴展A區' },
  CJK擴B: { name: 'CJK擴展B區', description: 'CJK統一漢字擴展B區' },
  CJK擴C: { name: 'CJK擴展C區', description: 'CJK統一漢字擴展C區' },
  CJK擴D: { name: 'CJK擴展D区', description: 'CJK統一漢字擴展D區' },
  CJK擴E: { name: 'CJK擴展E区', description: 'CJK統一漢字擴展E區' },
  CJK擴F: { name: 'CJK擴展F区', description: 'CJK統一漢字擴展F區' },
  CJK擴G: { name: 'CJK擴展G区', description: 'CJK統一漢字擴展G區' },
  CJK擴H: { name: 'CJK擴展H区', description: 'CJK統一漢字擴展H區' },
  CJK擴I: { name: 'CJK擴展I区', description: 'CJK統一漢字擴展I區' },
  CJK擴J: { name: 'CJK擴展J区', description: 'CJK統一漢字擴展J區' },
  到CJK擴A: { name: '到CJK擴A區', description: 'CJK基本區+擴展A區' },
  到CJK擴B: { name: '到CJK擴B區', description: 'CJK基本區+擴展A+B區' },
  到CJK擴C: { name: '到CJK擴C區', description: 'CJK基本區+擴展A+B+C區' },
  到CJK擴D: { name: '到CJK擴D區', description: 'CJK基本區+擴展A+B+C+D區' },
  到CJK擴E: { name: '到CJK擴E區', description: 'CJK基本區+擴展A+B+C+D+E區' },
  到CJK擴F: { name: '到CJK擴F區', description: 'CJK基本區+擴展A+B+C+D+E+F區' },
  到CJK擴G: { name: '到CJK擴G區', description: 'CJK基本區+擴展A+B+C+D+E+F+G區' },
  到CJK擴H: { name: '到CJK擴H區', description: 'CJK基本區+擴展A+B+C+D+E+F+G+H區' },
  到CJK擴I: { name: '到CJK擴I區', description: 'CJK基本區+擴展A+B+C+D+E+F+G+H+I區' },
  到CJK擴J: { name: '到CJK擴J區', description: 'CJK基本區+擴展A+B+C+D+E+F+G+H+I+J區' },
}

/** 單個 CJK 區塊 → cjkBlocks.json 裏的鍵。累積字集（到CJK擴X）不是單個區塊，不在這裏。 */
const 單區塊鍵: Partial<Record<漢字集名稱型别, string>> = {
  CJK基本: 'cjk_basic',
  CJK擴A: 'cjk_a',
  CJK擴B: 'cjk_b',
  CJK擴C: 'cjk_c',
  CJK擴D: 'cjk_d',
  CJK擴E: 'cjk_e',
  CJK擴F: 'cjk_f',
  CJK擴G: 'cjk_g',
  CJK擴H: 'cjk_h',
  CJK擴I: 'cjk_i',
  CJK擴J: 'cjk_j',
}

const 碼位 = (十六進制: string) => 'U+' + 十六進制.replace(/^0x/i, '').toUpperCase()

/**
 * 帶碼位範圍的字符集説明。
 *
 * 範圍一律從 `public/settings/cjkBlocks.json` 派生，不在這個檔裏寫死：名義上界與實際填充界
 * 是兩個數（擴F 名義到 U+2EBEF、實填到 U+2EBE0），而實際填充界每個 Unicode 版本都可能動
 * （18.0 加了 U+2B81E 𫠞）。從前這裏抄了一份，擴J 那一份抄錯了四千多個碼位也没人發現。
 */
export async function 取字符集説明(字符集: 漢字集名稱型别): Promise<string> {
  const 説明 = charsetInfo[字符集].description
  const 鍵 = 單區塊鍵[字符集]
  if (!鍵) return 説明

  await loadCJKBlockData()
  const 區塊 = getDefaultStore().get(CJK區塊數據原子狀態)?.blocks[鍵]
  if (!區塊) return 説明

  const 範圍 = `${碼位(區塊.start)}-${碼位(區塊.nominalEnd)}`
  return 區塊.end === 區塊.nominalEnd
    ? `${説明} (${範圍})`
    : `${説明} (${範圍}，實填到 ${碼位(區塊.end)})`
}

// 獲取字符集大小的函數
// 三種「表列」字符集的理論大小只需遍歷一次 charsets.json。
// 原實作每次呼叫都遍歷整張表，靜態重碼分析 14 個字符集 × 2 張碼表
// 會重複數十次遍歷；按 atom 數據引用緩存計數，數值不變。
let 字符集大小快取來源: 字符集數據型别 | null = null
let 字符集大小快取: Record<'GB2312' | '通用規範' | '常用國字', number> | null = null

export async function getCharsetSize(charsetType: 漢字集名稱型别): Promise<number> {
  await loadCharsetData()
  const charsetData = getDefaultStore().get(字符集數據原子狀態)
  if (!charsetData) return 0

  if (字符集大小快取來源 !== charsetData || !字符集大小快取) {
    let gb2312 = 0
    let 通規 = 0
    let 國字 = 0
    for (const record of Object.values(charsetData)) {
      if (record.is_gb2312) gb2312++
      if (record.is_tonggui) 通規++
      if (record.is_guozi) 國字++
    }
    字符集大小快取 = { GB2312: gb2312, 通用規範: 通規, 常用國字: 國字 }
    字符集大小快取來源 = charsetData
  }

  switch (charsetType) {
    case 'GB2312':
      return 字符集大小快取.GB2312
    case '通用規範':
      return 字符集大小快取.通用規範
    case '常用國字':
      return 字符集大小快取.常用國字
    default:
      return 0
  }
}

// 獲取理論字符集大小
export async function getTheoreticalCharsetSize(charsetType: 漢字集名稱型别): Promise<number> {
  await loadCJKBlockData()

  if (charsetType === 'GB2312' || charsetType === '通用規範' || charsetType === '常用國字') {
    return await getCharsetSize(charsetType)
  }

  const 邊界表 = 取區塊邊界()
  if (!邊界表) return 0

  // 累積字符集「到CJK擴X」：基本區到擴X 各區塊大小之和
  if (charsetType.startsWith('到')) {
    const 序 = CJK區塊名稱列表.indexOf(charsetType.slice(1) as CJK區塊名稱)
    if (序 < 0) {
      console.error(`未知的字符集類型: ${charsetType}`)
      return 0
    }
    let 總數 = 0
    for (let i = 0; i <= 序; i++) {
      const 邊界 = 邊界表[CJK區塊鍵列表[i]!]
      if (邊界) 總數 += 邊界.end - 邊界.start + 1
    }
    return 總數
  }

  // 單個 CJK 區塊
  const 鍵 = 單區塊鍵[charsetType]
  if (!鍵) {
    console.error(`未知的字符集類型: ${charsetType}`)
    return 0
  }
  const 邊界 = 邊界表[鍵]
  return 邊界 ? 邊界.end - 邊界.start + 1 : 0
}

/**
 * 過濾自定義字符集
 * 從一個自定義字符集合中，過濾出存在於預設字符集中的字符。
 * @param 預設字符集，可以是 "gb2312"、"tonggui"、"guozi" 或 CJK 區塊類型
 * @param 自定義字符集
 * @returns 過濾後的字符集
 */
export async function 過濾自定義字符集(
  預設字符集: 漢字集名稱型别,
  自定義字符集: Set<string>
): Promise<Set<string>> {
  const charset = new Set<string>()

  // 對於 gb2312、tonggui 和 guozi，直接從字符集數據中過濾
  if (預設字符集 === 'GB2312' || 預設字符集 === '通用規範' || 預設字符集 === '常用國字') {
    await loadCharsetData()
    const store = getDefaultStore()
    const charsetData = store.get(字符集數據原子狀態)
    if (!charsetData) return charset

    for (const char of 自定義字符集) {
      const record = charsetData[char]
      if (record) {
        if (預設字符集 === 'GB2312' && record.is_gb2312) {
          charset.add(char)
        } else if (預設字符集 === '通用規範' && record.is_tonggui) {
          charset.add(char)
        } else if (預設字符集 === '常用國字' && record.is_guozi) {
          charset.add(char)
        }
      }
    }
  } else {
    // 對於其他字符集，加載CJK塊數據並使用Unicode範圍檢查
    await loadCJKBlockData()
    const checker = 漢字集檢查器映射[預設字符集]
    if (!checker) {
      console.error(`找不到字符集檢查器: ${預設字符集}`)
      return charset
    }

    for (const char of 自定義字符集) {
      if (checker(char)) {
        charset.add(char)
      }
    }
  }

  return charset
}

/**
 * 一次遍歷算出全部「累積字符集」的成員集合。
 *
 * 靜態重碼分析要跑 14 個字符集，舊版每次呼叫
 * 過濾自定義字符集 都重新遍歷全部字符、鏈式呼叫最多 11 個檢查器，
 * 10 萬字 × 數十次呼叫是主要瓶頸。這裏對每個字符只做一次
 * 11 個數值區間比較，得出「最小命中區塊序號」，累積字符集
 * 「到X」即等價於該序號 ≤ X（與 isInCJKToX 的 OR 鏈完全等價）。
 * 前 3 個表列字符集仍按 charsets.json 的標誌位判定，數值不變。
 *
 * @param 字符集合 待分類的字符集合（通常是碼表的全部字符）
 * @returns 名稱 → 屬於該字符集的字符集合
 */
const CJK細胞區塊順序 = CJK區塊鍵列表

const CJK累積名稱順序: readonly 累積漢字集名稱型别[] = [
  'CJK基本',
  '到CJK擴A',
  '到CJK擴B',
  '到CJK擴C',
  '到CJK擴D',
  '到CJK擴E',
  '到CJK擴F',
  '到CJK擴G',
  '到CJK擴H',
  '到CJK擴I',
  '到CJK擴J',
]

export async function 批量過濾字符集(
  字符集合: Set<string>
): Promise<Map<累積漢字集名稱型别, Set<string>>> {
  const 結果 = new Map<累積漢字集名稱型别, Set<string>>()
  for (const 名稱 of ['GB2312', '通用規範', '常用國字', ...CJK累積名稱順序] as const) {
    結果.set(名稱, new Set<string>())
  }

  await loadCharsetData()
  await loadCJKBlockData()
  const 字符集數據 = getDefaultStore().get(字符集數據原子狀態)
  const 邊界表 = 取區塊邊界()
  if (!字符集數據 || !邊界表) return 結果

  const 區間 = CJK細胞區塊順序.map(名稱 => {
    const 邊界 = 邊界表[名稱]
    return 邊界 && Number.isFinite(邊界.start) && Number.isFinite(邊界.end) ? 邊界 : null
  })

  for (const char of 字符集合) {
    const record = 字符集數據[char]
    if (record) {
      if (record.is_gb2312) 結果.get('GB2312')!.add(char)
      if (record.is_tonggui) 結果.get('通用規範')!.add(char)
      if (record.is_guozi) 結果.get('常用國字')!.add(char)
    }

    const codePoint = char.codePointAt(0)
    if (!codePoint) continue

    let 最小命中 = -1
    for (let i = 0; i < 區間.length; i++) {
      const 邊界 = 區間[i]
      if (邊界 && codePoint >= 邊界.start && codePoint <= 邊界.end) {
        最小命中 = i
        break
      }
    }
    if (最小命中 < 0) continue

    for (let i = 最小命中; i < CJK累積名稱順序.length; i++) {
      const 名稱 = CJK累積名稱順序[i]
      if (!名稱) continue
      結果.get(名稱)!.add(char)
    }
  }

  return 結果
}
