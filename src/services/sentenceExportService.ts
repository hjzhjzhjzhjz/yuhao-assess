/**
 * 把一輪解碼結果導出成外部打分器能讀的文件
 *
 * 格式照 nova-ime/nova-eval 的 `nova_eval/score.py`：每行 `id<TAB>上屏文字`，
 * 順序不限，缺的 id 按空輸出計分。全部行都以「數字 + TAB」開頭時它才會按
 * 帶 id 的格式讀，所以**編號必須是純數字**——不是的話退回 1 起的序號並告知調用方。
 *
 * 兩條約定：
 * - 導出的是**整份語料**的每一行，不是只測過的那幾句。測評有句數上限，
 *   没測到的行留空，由外部打分器按空輸出計分（它自己會報缺了幾句）。
 * - 缺字句（碼表拼不出全碼）同樣留空：本頁没有「首選」可交，不能編一個。
 */

import type { 逐句明細 } from './sentenceEngine'

export interface 導出結果 {
  文本: string
  /** 總行數（= 語料句數） */
  總行數: number
  /** 有首選輸出的行數 */
  有輸出: number
  /** 留空的行數（没測到或缺字） */
  留空: number
  /** 語料自帶的 id 不是純數字：已退回 1 起序號 */
  編號非數字: boolean
}

const 純數字 = /^\d+$/

export function 生成首選結果文件(
  句子列: string[],
  逐句: Map<string, 逐句明細>,
  編號?: string[] | null
): 導出結果 {
  const 用自帶編號 = !!編號 && 編號.length === 句子列.length && 編號.every(號 => 純數字.test(號))
  const 行: string[] = []
  let 有輸出 = 0

  for (let i = 0; i < 句子列.length; i++) {
    const 句 = 句子列[i] ?? ''
    const 號 = 用自帶編號 ? (編號?.[i] ?? String(i + 1)) : String(i + 1)
    const 首選 = 逐句.get(句)?.首選 ?? ''
    if (首選) 有輸出 += 1
    行.push(`${號}\t${首選}`)
  }

  return {
    文本: `${行.join('\n')}\n`,
    總行數: 句子列.length,
    有輸出,
    留空: 句子列.length - 有輸出,
    編號非數字: !!編號 && 編號.length > 0 && !用自帶編號,
  }
}

/** 觸發瀏覽器下載一個文本文件（内容全在内存裏，不走服務器） */
export function 下載文本文件(文件名: string, 文本: string): void {
  const 類型 = 文件名.endsWith('.tsv') ? 'text/tab-separated-values' : 'text/plain'
  const 網址 = URL.createObjectURL(new Blob([文本], { type: `${類型};charset=utf-8` }))
  const 連結 = document.createElement('a')
  連結.href = 網址
  連結.download = 文件名
  document.body.appendChild(連結)
  連結.click()
  連結.remove()
  URL.revokeObjectURL(網址)
}
