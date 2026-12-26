/**
 * nova-eval 公開評測集（執行時抓取）
 *
 * 上游：`nova-ime/nova-eval` 的 `data/nova-eval.tsv`（5736 句、23 領域）。
 * 口徑：每行 `id / split / domain / sentence / zrm / pinyin / context`，TAB 分隔。
 * 本頁是形碼測評，`zrm`、`pinyin`、`context` 用不上，只取 `id`、`domain`、`sentence`。
 *
 * ⚠️ **爲什麽是執行時抓取、不是打包進本站**：
 * 上游 LICENSE 寫明「本許可只适用于本仓库的代码」——MIT **不覆蓋 data/**。
 * SOURCES.md 進一步説明：數據分别適用各原數據集許可，其中
 * `csc-lemon-*` / `chat-lccc` / `medical-cmedqa` 僅限研究或非商業，
 * `subtitle` / `weibo` / `review-*` / `legal-cail` / `news-thucnews` 許可未知。
 * 把它們提交進本站的公開倉庫屬於**再分發**，會違反上游與原數據集��條件。
 * 所以本站只在使用者點擊時從上游 CDN 拉取，頁面標明出處與許可狀態，
 * 數據本身不入庫、不入 git。
 *
 * 鏡像順序：jsDelivr（穩）→ raw.githubusercontent（備）→ gcore.jsDelivr（再備）。
 */

/** 上游原始出處 */
export const NOVA_EVAL出處 = 'https://github.com/nova-ime/nova-eval'
export const NOVA_EVAL數據地址 = `${NOVA_EVAL出處}/blob/main/data/nova-eval.tsv`
export const NOVA_EVAL許可説明地址 = `${NOVA_EVAL出處}/blob/main/SOURCES.md`

/** 執行時抓取用的鏡像（CORS 均爲 `*`） */
const 鏡像地址 = [
  'https://cdn.jsdelivr.net/gh/nova-ime/nova-eval@main/data/nova-eval.tsv',
  'https://raw.githubusercontent.com/nova-ime/nova-eval/main/data/nova-eval.tsv',
  'https://gcore.jsdelivr.net/gh/nova-ime/nova-eval@main/data/nova-eval.tsv',
]

/**
 * 各領域的許可狀態（對照上游 SOURCES.md，核對於 2026-11-30）。
 * 用來在頁面上提醒使用者：這些句子不是本站自有内容，商用前要自己確認原許可。
 */
export type 領域許可等級 = '寬鬆' | '僅限研究' | '許可未知' | '上傳者標注'

export interface 領域許可 {
  等級: 領域許可等級
  /** 一句話説明，原文出處與限制 */
  説明: string
}

export const 領域許可表: Record<string, 領域許可> = {
  'ime-cscd': { 等級: '寬鬆', 説明: 'CSCD-NS 輸入法真實拼寫錯誤糾正數據，MIT' },
  'csc-lemon-car': {
    等級: '僅限研究',
    説明: 'LEMON 拼寫糾錯基準，README 寫明僅限學術研究、不得商用',
  },
  'csc-lemon-cot': {
    等級: '僅限研究',
    説明: 'LEMON 拼寫糾錯基準，README 寫明僅限學術研究、不得商用',
  },
  'csc-lemon-enc': {
    等級: '僅限研究',
    説明: 'LEMON 拼寫糾錯基準，README 寫明僅限學術研究、不得商用',
  },
  'csc-lemon-gam': {
    等級: '僅限研究',
    説明: 'LEMON 拼寫糾錯基準，README 寫明僅限學術研究、不得商用',
  },
  'csc-lemon-mec': {
    等級: '僅限研究',
    説明: 'LEMON 拼寫糾錯基準，README 寫明僅限學術研究、不得商用',
  },
  'csc-lemon-new': {
    等級: '僅限研究',
    説明: 'LEMON 拼寫糾錯基準，README 寫明僅限學術研究、不得商用',
  },
  'csc-lemon-nov': {
    等級: '僅限研究',
    説明: 'LEMON 拼寫糾錯基準，README 寫明僅限學術研究、不得商用',
  },
  'chat-lccc': { 等級: '僅限研究', 説明: 'LCCC 清洗對話語料，README 寫明僅限科研用途' },
  'chat-kdconv': { 等級: '寬鬆', 説明: 'KdConv 知識驅動對話，Apache-2.0' },
  subtitle: {
    等級: '許可未知',
    説明: 'OpenSubtitles v2018 中文單語，OPUS 未聲明許可；屬影視字幕衍生文本',
  },
  'tech-csdn': {
    等級: '上傳者標注',
    説明: 'CSDN C 語言問答，上傳者標 CC-BY-SA-4.0，原帖權利未説明',
  },
  'tech-segmentfault': {
    等級: '上傳者標注',
    説明: 'SegmentFault 問答，上傳者標 Apache-2.0，原帖權利未説明',
  },
  'academic-csl': { 等級: '寬鬆', 説明: 'CSL 中文科學文獻摘要，Apache-2.0' },
  'review-shopping': { 等級: '許可未知', 説明: '電商評論，原出處自述作者與來源不詳' },
  'review-waimai': { 等級: '許可未知', 説明: '外賣評論，原出處自述作者與來源不詳' },
  weibo: { 等級: '許可未知', 説明: '微博情感語料，原出處自述作者與來源不詳；内容爲微博用户帖子' },
  'medical-cmedqa': { 等級: '僅限研究', 説明: 'cMedQA v2 醫療問答，README 寫明供非商業研究使用' },
  'legal-cail': {
    等級: '許可未知',
    説明: 'CAIL2018 法研杯刑事案件，倉庫 MIT 只覆蓋代碼，未給數據許可',
  },
  'news-thucnews': {
    等級: '許可未知',
    説明: 'THUCNews 新聞分類語料，官網對研究者免費開放、商用需聯繫',
  },
  'novel-webnovel': {
    等級: '上傳者標注',
    説明: '網絡小説，上傳者標 Apache-2.0，但小説原作有版權、上傳者不是權利人',
  },
  'web-cwt2': { 等級: '寬鬆', 説明: 'ChineseWebText 2.0，Apache-2.0' },
  'web-fineweb': {
    等級: '上傳者標注',
    説明: 'Chinese Fineweb Edu v2，上傳者標 Apache-2.0，但要求遵守 OpenCSG 社區許可協議',
  },
}

/**
 * 上游 domain 是英文 slug（`csc-lemon-gam` 之類），直接摆在表裏不好讀。
 * 這裏只給頁面顯示用；分組、許可查詢、導出仍用原始 slug，避免同一領域被拆成兩份。
 */
export const 領域中文名表: Record<string, string> = {
  'ime-cscd': '輸入法糾錯',
  'csc-lemon-car': '拼寫糾錯·汽車',
  'csc-lemon-cot': '拼寫糾錯·電商',
  'csc-lemon-enc': '拼寫糾錯·百科',
  'csc-lemon-gam': '拼寫糾錯·遊戲',
  'csc-lemon-mec': '拼寫糾錯·機械',
  'csc-lemon-new': '拼寫糾錯·新聞',
  'csc-lemon-nov': '拼寫糾錯·小説',
  'chat-lccc': '清洗對話',
  'chat-kdconv': '知識對話',
  subtitle: '影視字幕',
  'tech-csdn': 'CSDN 問答',
  'tech-segmentfault': '思否問答',
  'academic-csl': '科學文獻',
  'review-shopping': '電商評論',
  'review-waimai': '外賣評論',
  weibo: '微博情感',
  'medical-cmedqa': '醫療問答',
  'legal-cail': '法律案例',
  'news-thucnews': '新聞語料',
  'novel-webnovel': '網絡小説',
  'web-cwt2': '中文網頁',
  'web-fineweb': '教育網頁',
}

/** 未知領域（上傳 TSV 自帶標籤）原樣返回，不憑空翻譯 */
export function 取領域中文名(領域: string): string {
  return 領域中文名表[領域]?.trim() || 領域
}

/** 领域許可等級 → 頁面上的徽標文案 */
export const 許可等級文案: Record<領域許可等級, string> = {
  寬鬆: '寬鬆許可',
  僅限研究: '僅限研究',
  許可未知: '許可未知',
  上傳者標注: '上傳者標注',
}

/** 查某個領域的許可；上游新增了表格裏没有的領域時按「未知」處理，不編造 */
export function 取領域許可(領域: string): 領域許可 {
  return (
    領域許可表[領域] ?? {
      等級: '許可未知',
      説明: '上游新增領域，未在本站的許可對照表中，請查 SOURCES.md',
    }
  )
}

export interface nova評測集 {
  句子: string[]
  領域: string[]
  編號: string[]
  /** 與 句子 等長；nova-eval 的 split 列（eval0–eval3） */
  分片: string[]
  /** 與 句子 等長；nova-eval 的 context 列（帶上下文評測用） */
  上下文: string[]
  /** 實際命中的鏡像地址 */
  來源: string
  /** 各領域的句數 */
  領域句數: Map<string, number>
  /** 非空且上游表裏有的領域總數 */
  領域數: number
}

/**
 * 抓取上游 TSV 並解析。
 * 逐個鏡像試，成功即返回；全失敗則抛出最後一個錯誤。
 */
export async function 抓取nova評測集(
  選項: { 超時毫秒?: number; 鏡像?: readonly string[] } = {}
): Promise<nova評測集> {
  const 超時 = 選項.超時毫秒 ?? 60_000
  const 鏡像 = 選項.鏡像 ?? 鏡像地址
  let 最後錯誤: unknown = null

  for (const 地址 of 鏡像) {
    try {
      const 回應 = await fetch(地址, { signal: AbortSignal.timeout(超時) })
      if (!回應.ok) {
        最後錯誤 = new Error(`HTTP ${回應.status}`)
        continue
      }
      const 文本 = await 回應.text()
      const 解析 = 解析nova文本(文本)
      if (解析.句子.length === 0) {
        最後錯誤 = new Error('解析後没有句子')
        continue
      }
      return { ...解析, 來源: 地址 }
    } catch (err) {
      最後錯誤 = err
    }
  }
  throw new Error(
    `所有鏡像都失敗：${最後錯誤 instanceof Error ? 最後錯誤.message : String(最後錯誤)}`
  )
}

/**
 * 解析 nova-eval 格式的 TSV（不過濾、不改寫任何一行）。
 *
 * 自己寫而不是複用 `解析標註語料()`：上游的 `sentence` 列可能帶標點，
 * 而形碼測評只認純漢字句——但**這裏不能丢**，因爲丢了行號與 id 就對不上，
 * 導出的 `id<TAB>首選` 交回 `nova_eval.score` 會錯位。
 * 所以這裏只解析與統計，過濾交給調用方按需處理。
 */
export function 解析nova文本(文本: string): Omit<nova評測集, '來源'> {
  const 行 = 文本.replace(/^\uFEFF/, '').split(/\r?\n/)
  const 句子: string[] = []
  const 領域: string[] = []
  const 編號: string[] = []
  const 分片: string[] = []
  const 上下文: string[] = []
  const 領域句數 = new Map<string, number>()

  /* 按表頭定位列，而不是寫死 0/2/3：上游哪天調了列序也不會讀錯。
     表頭認不出來時退回上游當前的固定列序（id=0 / domain=2 / sentence=3）。 */
  let 句列 = 3
  let 域列 = 2
  let 號列 = 0
  let 片列 = 1
  let 上文列 = -1
  let 有表頭 = false
  for (const 原行 of 行) {
    const 行文 = 原行.replace(/\r$/, '')
    if (!行文.trim()) continue
    const 欄 = 行文.split('\t')
    if (!有表頭 && 欄[0]?.trim().toLowerCase() === 'id' && 欄.includes('sentence')) {
      有表頭 = true
      const 小寫 = 欄.map(名 => 名.trim().toLowerCase())
      const 句序 = 小寫.indexOf('sentence')
      const 域序 = 小寫.indexOf('domain')
      const 號序 = 小寫.indexOf('id')
      const 片序 = 小寫.indexOf('split')
      const 上文序 = 小寫.indexOf('context')
      if (句序 >= 0) 句列 = 句序
      if (域序 >= 0) 域列 = 域序
      if (號序 >= 0) 號列 = 號序
      if (片序 >= 0) 片列 = 片序
      上文列 = 上文序
      continue
    }
    if (欄.length <= 句列) continue
    const 句 = (欄[句列] ?? '').trim()
    if (!句) continue
    const 域 = 域列 >= 0 ? (欄[域列] ?? '').trim() : ''
    句子.push(句)
    領域.push(域)
    編號.push(號列 >= 0 ? (欄[號列] ?? '').trim() || String(句子.length) : String(句子.length))
    分片.push(片列 >= 0 ? (欄[片列] ?? '').trim() : '')
    上下文.push(上文列 >= 0 ? (欄[上文列] ?? '').trim() : '')
    if (域) 領域句數.set(域, (領域句數.get(域) ?? 0) + 1)
  }

  return { 句子, 領域, 編號, 分片, 上下文, 領域句數, 領域數: 領域句數.size }
}

/**
 * 一行提示：多少句、幾個領域、許可情况。
 * 許可分三档统计，页面上要让人一眼看出「這批數據不能隨便商用」。
 */
export function nova摘要(集: Omit<nova評測集, '來源'>): string {
  const 寬鬆 = new Set<string>()
  const 研究 = new Set<string>()
  const 未知 = new Set<string>()
  const 标注 = new Set<string>()
  for (const 域 of 集.領域句數.keys()) {
    const 等級 = 取領域許可(域).等級
    if (等級 === '寬鬆') 寬鬆.add(域)
    else if (等級 === '僅限研究') 研究.add(域)
    else if (等級 === '上傳者標注') 标注.add(域)
    else 未知.add(域)
  }
  const 細: string[] = [`${集.句子.length.toLocaleString()} 句`, `${集.領域數} 個領域`]
  if (寬鬆.size) 細.push(`寬鬆 ${寬鬆.size}`)
  if (研究.size) 細.push(`僅限研究 ${研究.size}`)
  if (标注.size) 細.push(`上傳者標注 ${标注.size}`)
  if (未知.size) 細.push(`許可未知 ${未知.size}`)
  return 細.join(' · ')
}
