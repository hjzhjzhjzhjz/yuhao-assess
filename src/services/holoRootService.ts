/**
 * 宇浩全息字根數據
 *
 * 瀏覽器不能直接讀 .duckdb，這裏讀由
 * `yuhao-db-query/scripts/導出整句測評字根數據.py` 導出的緊湊 TSV。
 * 只取「字符 → 拆分」兩列，供「速度與效率 → 字根手感」面板展示数据库字根拆解。
 */

import { 公開路徑 } from '../utils/publicPath'

type 全息字根表 = Map<string, string>

let 數據緩存: Promise<全息字根表> | null = null
let 字體緩存: Promise<void> | null = null

/** PUA 字根字形由 Yuniversus 提供；用 FontFace 加載可正確支援 GitHub Pages 子路徑 */
function 加載字根字體(): Promise<void> {
  if (字體緩存) return 字體緩存
  字體緩存 = (async () => {
    if (typeof document === 'undefined' || !document.fonts) return
    // 不能用 document.fonts.check('14px Yuniversus')：FontFace 未註册時 check 會回 true，
    // 導致字體永遠不加載、PUA 字根落到系統後備字形。這裏由 字體緩存 保證只加載一次。
    const 字體 = new FontFace(
      'Yuniversus',
      `url(${公開路徑('/fonts/Yuniversus.woff')}) format('woff')`,
      { unicodeRange: 'U+F400-F8FF' }
    )
    await 字體.load()
    document.fonts.add(字體)
  })().catch(錯誤 => {
    字體緩存 = null
    throw 錯誤
  })
  return 字體緩存
}

async function 讀取(): Promise<全息字根表> {
  const [回應] = await Promise.all([
    fetch(公開路徑('/data/yuhao-holo-roots.tsv')),
    加載字根字體().catch(() => undefined),
  ])
  if (!回應.ok) {
    throw new Error(`全息字根數據加載失敗：${回應.status} ${回應.statusText}`)
  }
  const 内容類型 = 回應.headers.get('content-type') ?? ''
  if (!/text|octet-stream/i.test(内容類型)) {
    throw new Error('全息字根數據不存在（SPA 回退到了首頁）')
  }

  const 文本 = await 回應.text()
  const 表: 全息字根表 = new Map()
  const 行數組 = 文本.split('\n')
  if (行數組[0]?.startsWith('字符')) 行數組.shift()

  for (const 行 of 行數組) {
    if (!行) continue
    const 分隔位置 = 行.indexOf('\t')
    if (分隔位置 <= 0) continue
    const 字符 = 行.slice(0, 分隔位置)
    const 拆解 = 行.slice(分隔位置 + 1).replace(/\r$/, '')
    if (拆解) 表.set(字符, 拆解)
  }
  return 表
}

/** 加載並緩存全息字根表；重複呼叫只讀一次 */
export async function 加載全息字根表(): Promise<全息字根表> {
  if (!數據緩存) {
    數據緩存 = 讀取().catch(錯誤 => {
      數據緩存 = null
      throw 錯誤
    })
  }
  return 數據緩存
}
