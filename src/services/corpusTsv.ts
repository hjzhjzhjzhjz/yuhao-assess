/**
 * 帶標籤評測語料（TSV）解析
 *
 * 口徑參考 nova-ime/nova-eval 的 `data/nova-eval.tsv`：TAB 分隔、首行表頭、
 * 字段内不含 TAB 與換行（不用引號轉義），列有 `id / split / domain / sentence /
 * zrm / pinyin / context`。本頁是形碼測評，`zrm`、`pinyin` 用不上而忽略；
 * `domain`（分領域）、`id`（導出對齊）、`split`（分片穩定性）、`context`（帶上下文評測）
 * 均解析保留——後兩者對應 nova-eval `replay/rime_replay.c` 的 `--context-prop` 口徑。
 *
 * ⚠️ 與「切分上傳語料」的根本區别：這條路徑**不過濾、不改寫任何一行**。
 * 句子保持原樣、順序不動、id 一一對應——否則導出的 `id<TAB>首選` 交回
 * nova_eval.score 會對不上號。非純漢字的行只做計數提示，不丢棄。
 */

/** 表頭裏哪些名字算「句子」列（大小寫不敏感） */
const 句子列名 = new Set(['sentence', '句子', '文本', 'text'])
const 領域列名 = new Set(['domain', '領域', '领域', 'category'])
const 編號列名 = new Set(['id', '編號', '编号'])
const 分片列名 = new Set(['split', '分片'])
const 上下文列名 = new Set(['context', '上下文'])

const 純漢字 = /^[\u4e00-\u9fff]+$/

export interface 標註語料統計 {
  /** 表頭之後的非空行數 */
  數據行數: number
  /** 最終參與測評的句數（= 句子.length） */
  保留句數: number
  /** sentence 列爲空的行 */
  空句: number
  /** 列數不够取到 sentence 列的行（表格本身殘缺） */
  欄位不足: number
  /** 句子含標點、數字、字母等非漢字的行：照樣參與測評，但會在頁面上提示 */
  非純漢字: number
}

export interface 標註語料 {
  句子: string[]
  /** 與 句子 等長；没有 domain 列時全爲空串 */
  領域: string[]
  /** 與 句子 等長；没有 id 列時按 1 起編號 */
  編號: string[]
  /** 與 句子 等長；没有 split 列時全爲空串 */
  分片: string[]
  /** 與 句子 等長；没有 context 列時全爲空串（nova-eval 带上文評測用） */
  上下文: string[]
  有領域: boolean
  有編號: boolean
  有分片: boolean
  有上下文: boolean
  表頭: string[]
  /** 認得出來但用不上的列（zrm / pinyin 等） */
  忽略列: string[]
  統計: 標註語料統計
}

/**
 * 文本是不是帶表頭的標註語料；不是則返回 null，調用方退回純文本切分管線。
 *
 * 判定條件：首個非空行含 TAB，且表頭裏有句子列。寧可漏判不可誤判——
 * 誤判會把普通 txt 當成表格，句子列取錯就全亂了。
 */
export function 解析標註語料(文本: string): 標註語料 | null {
  const 行 = 文本.replace(/^\uFEFF/, '').split(/\r?\n/)
  let 起始 = 0
  while (起始 < 行.length && !(行[起始] ?? '').trim()) 起始 += 1
  if (起始 >= 行.length) return null

  const 表頭行 = 行[起始] ?? ''
  if (!表頭行.includes('\t')) return null
  const 表頭 = 表頭行.split('\t').map(名 => 名.trim())
  const 找列 = (集合: Set<string>) => 表頭.findIndex(名 => 集合.has(名.toLowerCase()))
  const 句列 = 找列(句子列名)
  if (句列 < 0) return null
  const 域列 = 找列(領域列名)
  const 號列 = 找列(編號列名)
  const 片列 = 找列(分片列名)
  const 上文列 = 找列(上下文列名)

  const 句子: string[] = []
  const 領域: string[] = []
  const 編號: string[] = []
  const 分片: string[] = []
  const 上下文: string[] = []
  const 統計: 標註語料統計 = {
    數據行數: 0,
    保留句數: 0,
    空句: 0,
    欄位不足: 0,
    非純漢字: 0,
  }

  for (let i = 起始 + 1; i < 行.length; i++) {
    const 原行 = (行[i] ?? '').replace(/\r$/, '')
    if (!原行.trim()) continue
    統計.數據行數 += 1
    const 欄 = 原行.split('\t')
    if (欄.length <= 句列) {
      統計.欄位不足 += 1
      continue
    }
    const 句 = (欄[句列] ?? '').trim()
    if (!句) {
      統計.空句 += 1
      continue
    }
    if (!純漢字.test(句)) 統計.非純漢字 += 1
    句子.push(句)
    領域.push(域列 >= 0 ? (欄[域列] ?? '').trim() : '')
    編號.push(號列 >= 0 ? (欄[號列] ?? '').trim() : String(句子.length))
    分片.push(片列 >= 0 ? (欄[片列] ?? '').trim() : '')
    上下文.push(上文列 >= 0 ? (欄[上文列] ?? '').trim() : '')
  }

  統計.保留句數 = 句子.length
  const 用到 = new Set([句列, 域列, 號列, 片列, 上文列])
  return {
    句子,
    領域,
    編號,
    分片,
    上下文,
    有領域: 域列 >= 0,
    有編號: 號列 >= 0,
    有分片: 片列 >= 0,
    有上下文: 上文列 >= 0,
    表頭,
    忽略列: 表頭.filter((_, 序) => !用到.has(序)),
    統計,
  }
}

/** 上傳成功後的一行提示：多少句、幾個領域、忽略了哪些列 */
export function 標註語料摘要(語料: 標註語料): string {
  const { 統計 } = 語料
  const 領域數 = new Set(語料.領域.filter(名 => 名)).size
  const 明細: string[] = []
  if (語料.有領域) 明細.push(`${領域數} 個領域`)
  if (語料.有分片) 明細.push(`${new Set(語料.分片.filter(名 => 名)).size} 個分片`)
  const 有上文句 = 語料.上下文.filter(文 => 文).length
  if (語料.有上下文 && 有上文句 > 0) 明細.push(`${有上文句.toLocaleString()} 句帶上下文`)
  if (語料.忽略列.length > 0) 明細.push(`忽略 ${語料.忽略列.join(' / ')} 列`)
  if (統計.非純漢字 > 0) 明細.push(`${統計.非純漢字.toLocaleString()} 句含非漢字（照常參與）`)
  const 丢棄 = 統計.空句 + 統計.欄位不足
  if (丢棄 > 0) 明細.push(`跳過 ${丢棄.toLocaleString()} 行空句或殘缺行`)
  return `${統計.保留句數.toLocaleString()} 句${明細.length > 0 ? `（${明細.join('、')}）` : ''}`
}
