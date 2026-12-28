import { 公開路徑 } from '../utils/publicPath'

/**
 * 大字集數據源：每行一個漢字，收録基本區、擴A、擴B–E、擴G、兼容兩區與〇，
 * 按 Unicode 升序排列（原始文件 大字集.txt，30,272 個不重複字符）。
 *
 * 與 charsets.json / cjkBlocks.json 的 14 個固定字符集劃分相互獨立，
 * 作爲「字集覆蓋」面板的主參照字集，不影響靜態重碼 schema 與 CLI 口徑。
 */
export const 大字集文件名 = '大字集.txt'

let 快取: Promise<Set<string>> | null = null

export function 大字集路徑(): string {
  return 公開路徑(`/data/${大字集文件名}`)
}

/** 解析換行分隔的字表；防禦性去重，保持集合語義 */
export function 解析大字集文本(文本: string): Set<string> {
  const 集合 = new Set<string>()
  for (const 行 of 文本.split(/\r?\n/)) {
    const 字 = 行.trim()
    if (字) 集合.add(字)
  }
  return 集合
}

/** 加載並緩存大字集；失敗時清空緩存以便重試 */
export async function 加載大字集(): Promise<Set<string>> {
  if (!快取) {
    快取 = fetch(大字集路徑())
      .then(res => {
        if (!res.ok) throw new Error(`加載大字集失敗: ${res.status} ${res.statusText}`)
        return res.text()
      })
      .then(解析大字集文本)
      .catch(錯誤 => {
        快取 = null
        throw 錯誤
      })
  }
  return 快取
}

/** 統計字符集合中落入大字集的元素個數（ |A ∩ S| ） */
export function 統計大字集收録(字符集合: Iterable<string>, 大字集: ReadonlySet<string>): number {
  let 收録 = 0
  for (const 字 of 字符集合) if (大字集.has(字)) 收録 += 1
  return 收録
}

/** 取字符集合與大字集的交集 */
export async function 過濾大字集(字符集合: Set<string>): Promise<Set<string>> {
  const 大字集 = await 加載大字集()
  const 結果 = new Set<string>()
  for (const 字 of 字符集合) if (大字集.has(字)) 結果.add(字)
  return 結果
}

export async function 大字集理論字數(): Promise<number> {
  return (await 加載大字集()).size
}
