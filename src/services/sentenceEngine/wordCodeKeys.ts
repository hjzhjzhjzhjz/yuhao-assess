/**
 * 最長匹配詞碼鍵流（移植自 Hime `crates/hime-core/src/eval.rs::sentence_keys` / `usable_code`）
 *
 * 逐字全碼連打只反映字碼表，評価不到簡碼與詞碼的設計。這條路徑按「從當前位置起
 * 最長 ≤8 字、且有一個解碼器會接受的可用碼」逐段推進：
 * - 可用碼至少 2 鍵（`MIN_WORD_CODE`）；
 * - 多字詞必須是該碼的首選（rank=1），否則要靠選重鍵，不在純鍵流裏；
 * - 單字不限名次，因爲解碼器的單字重碼組句（`allow_duplicate_single`）容許任意名次。
 *
 * Hime 明確否定「全句最短鍵流」：短語碼在長鍵流中會錯誤合併，逐位置最長匹配才與
 * 真實輸入法的分段一致。没有詞語表時，這條路徑退化爲「每字最短 ≥2 鍵簡碼」。
 */

import type { 整句詞圖 } from './lexicon'

/** 每段最多匹配的字數（Hime `MAX_WORD_CHARS`） */
export const 最大詞字數 = 8
/** 可用碼的最少鍵數（Hime `MIN_WORD_CODE`） */
export const 最小詞碼鍵數 = 2

/** 找一個能直接打出 `詞` 且不需選重鍵的最短碼；找不到返回 null */
export function 可用詞碼(圖: 整句詞圖, 詞: string): string | null {
  const 單字 = [...詞].length === 1
  for (const 碼 of 圖.取拼法(詞)) {
    if (碼.length < 最小詞碼鍵數) continue
    const 邊組 = 圖.取邊(碼)
    if (!邊組) continue
    if (邊組.some(邊 => 邊.文本 === 詞 && (單字 || 邊.名次 === 1))) return 碼
  }
  return null
}

/**
 * 把句子切成「最長匹配詞碼」段；任一字找不到可用碼則整句返回 null（缺字句）。
 * 返回的是每段鍵碼（與 `取逐字全碼分段` 同形，可直接複用當量／分桶／解碼管線）。
 */
export function 取最長匹配詞碼分段(句: string, 圖: 整句詞圖): string[] | null {
  const 字 = [...句]
  const 段: string[] = []
  let 位置 = 0
  while (位置 < 字.length) {
    let 命中: { 碼: string; 字數: number } | null = null
    const 上限 = Math.min(最大詞字數, 字.length - 位置)
    for (let 長 = 上限; 長 >= 1; 長--) {
      const 詞 = 字.slice(位置, 位置 + 長).join('')
      const 碼 = 可用詞碼(圖, 詞)
      if (碼 !== null) {
        命中 = { 碼, 字數: 長 }
        break
      }
    }
    if (!命中) return null
    段.push(命中.碼)
    位置 += 命中.字數
  }
  return 段.length > 0 ? 段 : null
}

/** 最長匹配詞碼連打鍵流 */
export function 取最長匹配詞碼(句: string, 圖: 整句詞圖): string | null {
  const 段 = 取最長匹配詞碼分段(句, 圖)
  return 段 ? 段.join('') : null
}
