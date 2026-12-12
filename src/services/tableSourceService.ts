/**
 * 碼表來源：只讀 `forfudan/yuhao-assess-data` 的 `tables` 目録。
 *
 * 從前每個方案帶自己的「碼表下載鏈接」（官方站點、zhuyuhao.com 鏡像），又慢又分散；
 * 現在按方案標識符去數據倉庫取同名 `<標識符>.txt`，流式讀完就解析，不落盤、不進本倉庫。
 * 不再回退到方案自帶的鏈接：倉庫裏没有就是没有，報錯讓使用者知道。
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
  /** 給成功訊息用的短説明 */
  來源: string
}

/** 某個方案在數據倉庫裏的表格鏈接（展示用，取第一個 CDN）。 */
export function 表格鏈接(標識符: string): string {
  return `${表格基礎鏈接[0]}/${encodeURIComponent(標識符)}.txt`
}

/** 抓取順序：數據倉庫 `tables/<標識符>.txt` 的三個入口，逐個試到連上爲止。 */
export function 取得碼表來源候選(標識符: string): 碼表來源候選[] {
  return 表格基礎鏈接.map(基礎 => ({
    鏈接: `${基礎}/${encodeURIComponent(標識符)}.txt`,
    來源: 'tables',
  }))
}
