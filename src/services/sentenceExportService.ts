/**
 * 把一輪解碼結果導出成外部打分器能讀的文件
 *
 * 格式照 nova-ime/nova-eval 的 `nova_eval/score.py`：每行 `id<TAB>上屏文字`，
 * 順序不限，缺的 id 按空輸出計分。全部行都以「數字 + TAB」開頭時它才會按
 * 帶 id 的格式讀，所以**編號必須是純數字**——不是的話退回 1 起的序號並告知調用方。
 *
 * 三條約定：
 * - 導出的是**整份語料**的每一行，不是只測過的那幾句。測評有句數上限，
 *   没測到的行留空，由外部打分器按空輸出計分（它自己會報缺了幾句）。
 * - 缺字句（碼表拼不出全碼）同樣留空：本頁没有「首選」可交，不能編一個。
 * - 輸出文本始終按 `score.py::SPACE` 清除全部空白（含全角空格）；歸一化
 *   （其它→其他、她/它→他、地/得→的）默認關閉＝嚴格口徑，需要復現官方
 *   分數時再打開。導出前自檢 id 是否 1..N 完備且無重複，避免外部打分器
 *   因重複 id 直接報錯或因缺 id 靜默失分。
 */

import type { 逐句明細 } from './sentenceEngine'

export interface 導出校驗 {
  /** 實際導出的 id 是否 1..N 完備且無重複 */
  完備: boolean
  /** 出現不止一次的 id（最多列 10 個） */
  重複編號: string[]
  /** 1..N 中缺失的 id（最多列 10 個） */
  缺失編號: string[]
  重複總數: number
  缺失總數: number
}

export interface 導出選項 {
  /** 清除全部空白（含全角空格），對齊 score.py::SPACE；默認 true */
  清理空白?: boolean
  /** 套用 nova-eval 默認歸一化；默認 false（嚴格口徑） */
  歸一化?: boolean
}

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
  /** id 完備性與重複自檢 */
  校驗: 導出校驗
}

const 純數字 = /^\d+$/

/**
 * 對齊 nova_eval.score：先 `SPACE.sub("", out)` 删掉全部空白（含全角空格），
 * 再可選做 `norm`（其它→其他，她/它→他，地/得→的）。
 * 官方 `score()` 對標準句也做 norm，所以交回官方打分器復現時只需對輸出做同樣變換。
 */
export function 清理nova輸出(文本: string, 歸一化 = false): string {
  const 去空白 = 文本.replace(/\s+/g, '')
  return 歸一化
    ? 去空白
        .replace(/其它/g, '其他')
        .replace(/[她它]/g, '他')
        .replace(/[地得]/g, '的')
    : 去空白
}

/** 自檢 id：score.py::load_output 對重複 id 直接 sys.exit，對缺失 id 按空輸出計分 */
function 校驗編號(編號列: string[], 用自帶編號: boolean): 導出校驗 {
  const 出現 = new Map<string, number>()
  for (const 號 of 編號列) 出現.set(號, (出現.get(號) ?? 0) + 1)
  const 重複 = [...出現.entries()].filter(([, 次]) => 次 > 1).map(([號]) => 號)
  const 缺失: string[] = []
  if (用自帶編號) {
    for (let i = 1; i <= 編號列.length; i++) {
      const 號 = String(i)
      if (!出現.has(號)) 缺失.push(號)
    }
  }
  return {
    完備: 重複.length === 0 && 缺失.length === 0,
    重複編號: 重複.slice(0, 10),
    缺失編號: 缺失.slice(0, 10),
    重複總數: 重複.length,
    缺失總數: 缺失.length,
  }
}

export function 生成首選結果文件(
  句子列: string[],
  逐句: Map<string, 逐句明細>,
  編號?: string[] | null,
  選項: 導出選項 = {}
): 導出結果 {
  const 用自帶編號 = !!編號 && 編號.length === 句子列.length && 編號.every(號 => 純數字.test(號))
  const 清理 = 選項.清理空白 ?? true
  const 歸一化 = 選項.歸一化 ?? false
  const 行: string[] = []
  const 實際編號: string[] = []
  let 有輸出 = 0

  for (let i = 0; i < 句子列.length; i++) {
    const 句 = 句子列[i] ?? ''
    const 號 = 用自帶編號 ? (編號?.[i] ?? String(i + 1)) : String(i + 1)
    實際編號.push(號)
    let 首選 = 逐句.get(句)?.首選 ?? ''
    if (清理 || 歸一化) 首選 = 清理nova輸出(首選, 歸一化)
    if (首選) 有輸出 += 1
    行.push(`${號}\t${首選}`)
  }

  return {
    文本: `${行.join('\n')}\n`,
    總行數: 句子列.length,
    有輸出,
    留空: 句子列.length - 有輸出,
    編號非數字: !!編號 && 編號.length > 0 && !用自帶編號,
    校驗: 校驗編號(實際編號, 用自帶編號),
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
