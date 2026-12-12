/**
 * 碼表來源：運行時直接讀 `forfudan/yuhao-assess-data` 的 `tables` 目録。
 *
 * 從前每個方案帶自己的「碼表下載鏈接」（官方站點、zhuyuhao.com 鏡像），又慢又分散；
 * 現在按方案標識符去數據倉庫取同名 `<標識符>.txt`，流式讀完就解析，不落盤、不進本倉庫。
 * 倉庫裏没有的方案（例如宇浩系列仍挂在 shurufa.app）回退到方案自帶的鏈接。
 */

/** 數據倉庫 `tables` 目録的幾個入口，按順序試；三個都帶 `access-control-allow-origin: *`。 */
const 表格基礎鏈接 = [
  'https://cdn.jsdelivr.net/gh/forfudan/yuhao-assess-data@main/tables',
  'https://gcore.jsdelivr.net/gh/forfudan/yuhao-assess-data@main/tables',
  'https://raw.githubusercontent.com/forfudan/yuhao-assess-data/main/tables',
] as const

/** 給使用者看的倉庫頁面（表格目録）。 */
export const 表格倉庫頁面鏈接 = 'https://github.com/forfudan/yuhao-assess-data/tree/main/tables'

export interface 碼表來源候選 {
  鏈接: string
  /** 給成功訊息用的短説明：tables 還是方案鏈接 */
  來源: string
}

/** 某個方案在數據倉庫裏的表格鏈接（展示用，取第一個 CDN）。 */
export function 表格鏈接(標識符: string): string {
  return `${表格基礎鏈接[0]}/${encodeURIComponent(標識符)}.txt`
}

/**
 * 抓取順序：先試數據倉庫 `tables/<標識符>.txt` 的三個入口，再回退到方案自帶的下載鏈接。
 * 倉庫裏没有這個方案時，前三個會 404，落到回退鏈接上。
 */
export function 取得碼表來源候選(標識符: string, 原鏈接?: string): 碼表來源候選[] {
  const 候選: 碼表來源候選[] = 表格基礎鏈接.map(基礎 => ({
    鏈接: `${基礎}/${encodeURIComponent(標識符)}.txt`,
    來源: 'tables',
  }))
  if (原鏈接 && !候選.some(項 => 項.鏈接 === 原鏈接)) {
    候選.push({ 鏈接: 原鏈接, 來源: '方案鏈接' })
  }
  return 候選
}
