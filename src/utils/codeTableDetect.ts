/**
 * 碼表配置輕量偵測（主線程用）
 *
 * Worker 那邊的「解析失敗才試其它組合」是被動補救；這裏在使用者選好文件、
 * 還没點解析時就抽樣判斷分隔符與列序，回填到方案配置，讓使用者一進來就看到
 * 正確值（仍可手動覆蓋）。只抽前幾百行、用 Unicode 屬性判漢字，不加载 CJK 區塊，
 * 因此可以在主線程同步跑而不用等 Worker。
 */
import type { 列序, 碼表分隔符 } from '@/services/workerTypes'

export interface 碼表配置偵測結果 {
  分隔符: 碼表分隔符
  第一列類型: 列序
  /** 實際抽樣的非空行數 */
  採樣行數: number
  /** 第一列是單個漢字的行數 */
  字符在前票數: number
  /** 第二列（或第一列）是單個漢字的行數 */
  編碼在前票數: number
}

const 候選分隔符: 碼表分隔符[] = ['製表符', '空格', '逗號', '分號']

/** 分隔符 → 正則；「空格」用 \s+ 兼容 tab，作爲萬能兜底 */
function 取正則(分隔符: 碼表分隔符): RegExp {
  switch (分隔符) {
    case '製表符':
      return /\t+/
    case '逗號':
      return /,/
    case '分號':
      return /;/
    default:
      return /\s+/
  }
}

/** 平局時的優先級：越具體越優先，空格太寬泛放最後 */
const 優先級: Record<碼表分隔符, number> = { 製表符: 3, 逗號: 2, 分號: 1, 空格: 0 }

function 是單漢字(值: string | undefined): boolean {
  if (!值) return false
  return Array.from(值).length === 1 && /\p{Script=Han}/u.test(值)
}

/**
 * 抽樣偵測碼表配置。
 * @returns 有足夠把握時返回結果，否則 null（不瞎猜，保留方案原設定）
 */
export function 偵測碼表配置(文本: string, 採樣上限 = 500): 碼表配置偵測結果 | null {
  const 行數組 = 文本.split('\n')
  const 樣本: string[] = []
  for (const 原始行 of 行數組) {
    const 行 = 原始行.trim()
    if (!行 || 行.startsWith('#') || 行.startsWith('//')) continue
    樣本.push(行)
    if (樣本.length >= 採樣上限) break
  }
  if (樣本.length === 0) return null

  let 最佳: { 分隔符: 碼表分隔符; 有效行: number; 字符票: number; 編碼票: number } | null = null

  for (const 分隔符 of 候選分隔符) {
    const 正則 = 取正則(分隔符)
    let 有效行 = 0
    let 字符票 = 0
    let 編碼票 = 0
    for (const 行 of 樣本) {
      const 部分 = 行.split(正則)
      if (部分.length < 2) continue
      const 左是字 = 是單漢字(部分[0])
      const 右是字 = 是單漢字(部分[1])
      if (!左是字 && !右是字) continue
      有效行 += 1
      if (左是字) 字符票 += 1
      if (右是字) 編碼票 += 1
    }
    if (有效行 === 0) continue
    if (
      !最佳 ||
      有效行 > 最佳.有效行 ||
      (有效行 === 最佳.有效行 && 優先級[分隔符] > 優先級[最佳.分隔符])
    ) {
      最佳 = { 分隔符, 有效行, 字符票, 編碼票 }
    }
  }

  if (!最佳) return null
  return {
    分隔符: 最佳.分隔符,
    第一列類型: 最佳.字符票 >= 最佳.編碼票 ? '字符' : '編碼',
    採樣行數: 樣本.length,
    字符在前票數: 最佳.字符票,
    編碼在前票數: 最佳.編碼票,
  }
}
