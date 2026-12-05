/**
 * 鍵對當量查表
 *
 * 當量表（`public/settings/equivTable.json`，陳一凡《鍵位相關速度當量的研究》）只有
 * 標準的半形小寫鍵位：2116 個兩字符組合，字符集是 `,-./0-9;=[]_a-z`。
 *
 * 但用户上傳的碼表未必聽話：形碼方案常用大寫字母（倉頡、五筆一類的碼表滿眼是 `A`–`Y`），
 * 偶爾還有全形字母。直接拿 `甲 + 乙` 去查會**全部落空**，於是整頁「鍵均當量」都是 0.000，
 * 看起來像算錯了，其實是一個鍵對都没匹配上。查之前統一規範化一次即可。
 */

/** 全形 `！`–`～` 與半形相差的碼位 */
const 全形偏移 = 0xfee0 // 0xff01 - 0x21

/** 鍵位規範化：全形轉半形，再轉小寫。非全形的字符原樣保留。 */
export function 規範鍵位(鍵: string): string {
  let 結果 = ''
  for (const 字 of 鍵) {
    const 碼位 = 字.codePointAt(0) ?? 0
    結果 += 碼位 >= 0xff01 && 碼位 <= 0xff5e ? String.fromCodePoint(碼位 - 全形偏移) : 字
  }
  return 結果.toLowerCase()
}

/**
 * 取一對相鄰鍵的當量。先按原樣查（絶大多數碼表都是小寫），没命中再規範化重查一次，
 * 這樣規範化帶來的開銷只在真的碰到大寫/全形碼表時才付出。
 */
export function 取鍵對當量(
  當量表: Record<string, number>,
  甲: string,
  乙: string
): number | undefined {
  const 原樣 = 當量表[甲 + 乙]
  if (原樣 !== undefined) return 原樣
  const 規範 = 規範鍵位(甲) + 規範鍵位(乙)
  if (規範 === 甲 + 乙) return undefined
  return 當量表[規範]
}
