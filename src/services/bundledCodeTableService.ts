/**
 * 内置码表服务
 *
 * 17 份官方码表已预下载并固化在 public/tables/，随站点一起部署（同源静态资源）。
 * 打开「码表解析」时直接读取内置表，不再向 shurufa.app / zhuyuhao.com 发起慢速请求；
 * 仅当用户显式选择「强制从官网抓取」或方案不在内置清单中时，才回退外链。
 *
 * 清单由 public/tables/manifest.json 维护，含每份表的文件名、字节数与码表解析哈希，
 * 与 public/settings/schemes-index.json 中的哈希值逐份对应。
 */

import 内置清單 from '../../public/tables/manifest.json'
import { type 文本編碼, 解碼文本 } from '@/utils/decodeText'
import { 公開路徑 } from '@/utils/publicPath'

export interface 内置碼表條目 {
  文件: string
  字節數: number
  碼表哈希值: string
  sha256: string
  碼表下載鏈接: string
}

export const 内置碼表清單: Record<string, 内置碼表條目> = 内置清單.tables

/** 按官方下載鏈接反查内置碼表（用于克隆／改名後的方案） */
function 按鏈接找文件(下載鏈接?: string): string | null {
  if (!下載鏈接) return null
  for (const 條目 of Object.values(内置碼表清單)) {
    if (條目.碼表下載鏈接 === 下載鏈接) return 條目.文件
  }
  return null
}

/** 方案有内置碼表時返回同源靜態路徑，否則返回 null */
export function 取内置碼表路徑(標識符?: string, 下載鏈接?: string): string | null {
  const 文件 = (標識符 ? 内置碼表清單[標識符]?.文件 : undefined) ?? 按鏈接找文件(下載鏈接)
  return 文件 ? 公開路徑(`tables/${文件}`) : null
}

export interface 内置碼表結果 {
  文本: string
  編碼: 文本編碼
  字節數: number
}

/** 從同源靜態資源讀取内置碼表；失敗時抛錯，由調用方決定是否回退聯網 */
export async function 讀取内置碼表(路徑: string): Promise<内置碼表結果> {
  const 響應 = await fetch(路徑)
  if (!響應.ok) throw new Error(`内置碼表讀取失敗: ${響應.status} ${響應.statusText}`)
  const 緩衝 = await 響應.arrayBuffer()
  const { 文本, 編碼 } = 解碼文本(緩衝)
  return { 文本, 編碼, 字節數: 緩衝.byteLength }
}
