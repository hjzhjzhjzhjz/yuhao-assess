#!/usr/bin/env bun
/**
 * 批量重算内置方案的測評結果，並回寫 yuhao-assess-data/schemes/
 *
 * 當量表或選重鍵口徑一改，各方案 JSON 裏存檔的數字就過時了，
 * 而對比頁會把「當前方案現算的值」和「内置方案的存檔值」並排顯示，
 * 口徑不一致排名就是錯的。這個腳本用碼表重跑一遍，讓存檔值回到同一口徑。
 *
 * 重算範圍：**全部五項測評結果**，一項不留。
 *
 * 從前只重算「受當量表和選重鍵口徑影響」的那幾項，其餘原樣保留。那個劃分站不住：
 * 靜態重碼受 charsets.json 的字集定義影響，動態選重、候選個數同理，而這些都會改。
 * 2026-10-06 對賬查出存檔裏所有方案的 GB2312 一行都還是舊的（實際字符數 6764，
 * 而 charsets.json 是 6763），五筆986 的 GB2312 重碼字數更是 427 對 123——
 * 都是「不重算就永遠不會回到新口徑」。既然如此就全部重算，别再分類。
 *
 * 五項直接調 `src/cli/analyzer.ts` 的 `runAllAnalyses`，與 `bun cli` 同一支。
 *
 * **算出來一樣就不動那個文件**：各分析塊逐項比對（忽略它自己的時間戳），
 * 全等就把舊的那一塊原樣留下，連 更新時間 都不改；整個方案都没變就根本不寫盤。
 * 這樣 `git status` 裏列出來的就真的是「數值變了」的那幾個方案。
 *
 * 碼表來源優先級：
 *   1. yuhao-assess-data/tables/<方案>.txt（有就用，便於把碼表釘在某個版本）
 *   2. 方案 JSON 的 元數據.碼表下載鏈接（自動下載，緩存到 .cache/tables/）
 *
 * 用法：
 *   bun recompute            重算並回寫
 *   bun recompute --dry-run  只報告差異，不寫文件
 *   bun recompute --refresh  忽略碼表下載緩存，全部重新拉取和重算
 *   bun recompute xuma sky   只重算指定方案
 *
 * 注意：腳本直接複用 src/services 下的生産代碼，不另寫一份解析邏輯，
 * 以免和網頁端算出不同的結果。瀏覽器 API（fetch）在下面用本地文件墊片。
 */

import { existsSync } from 'node:fs'
import path from 'node:path'

const APP_DIR = path.resolve(import.meta.dir, '..')
const PUBLIC_DIR = path.join(APP_DIR, 'public')
const DATA_REPO = path.resolve(APP_DIR, '../yuhao-assess-data')
const TABLES_DIR = path.join(DATA_REPO, 'tables')
/** 有數據倉就寫數據倉；没有時直接改本站 public/schemes（站上用的就是這份） */
const 數據倉方案目録 = path.join(DATA_REPO, 'schemes')
const SCHEMES_DIR = existsSync(數據倉方案目録)
  ? 數據倉方案目録
  : path.join(APP_DIR, 'public/schemes')
const CACHE_DIR = path.join(APP_DIR, '.cache/tables')
const 語料緩存路徑 = path.join(APP_DIR, '.cache/nova-eval.tsv')

// ---------------------------------------------------------------------------
// 瀏覽器 API 墊片：服務層用 fetch('/settings/...') 讀數據，這裏改讀本地 public/
// ---------------------------------------------------------------------------
const 原生fetch = globalThis.fetch
globalThis.fetch = (async (資源: unknown, 選項?: unknown) => {
  const url = String(資源)
  // Bun 裏 import.meta.env.BASE_URL 未定義時，公開路徑() 會拼出 'undefined/data/...'，
  // 這裡把這個前綴也當成本地根路徑處理，讓整句模型／delta 表能從 public/ 讀到。
  let 路徑 = url
  if (路徑.startsWith('undefined/')) 路徑 = `/${路徑.slice('undefined/'.length)}`
  else if (路徑.startsWith('undefined') && !路徑.startsWith('undefined://')) {
    // 前綴為 undefined 時字串相加沒有斜線：'undefined' + 'data/...' = 'undefineddata/...'
    路徑 = `/${路徑.slice('undefined'.length)}`
  }
  if (路徑.startsWith('/')) {
    const 文件路徑 = path.join(PUBLIC_DIR, 路徑)
    if (!(await Bun.file(文件路徑).exists())) return new Response('', { status: 404 })
    return new Response(Bun.file(文件路徑))
  }
  return 原生fetch(資源 as string, 選項 as RequestInit)
}) as typeof fetch

const { runAllAnalyses } = await import('../src/cli/analyzer.ts')
const { 簡碼效率N值列表 } = await import('../src/services/shortCodeEfficiencyService.ts')
const { 碼表處理服務實例 } = await import('../src/services/codeTableService.ts')
const { 默認選重鍵表 } = await import('../src/types/scheme.ts')
const { 計算語料元數據 } = await import('../src/services/corpusMeta.ts')
const { 解析nova文本 } = await import('../src/services/novaEvalCorpus.ts')
const { 手感字頻來源列表, 取手感分項摘要, 診斷碼表手感 } = await import(
  '../src/services/fingeringDiagnosisService.ts'
)
const { 計算整句測評, 建立整句測評摘要 } = await import(
  '../src/services/sentenceEvaluationService.ts'
)
const { 加載4gramDelta表, 加載内置整句模型, 建立整句引擎, 評估句準率 } = await import(
  '../src/services/sentenceEngine/index.ts'
)
const { loadCharFrequency, loadEquivTable } = await import('../src/cli/node-adapter.ts')

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

/**
 * 讀取碼表文本
 *
 * 倉庫裏有的碼表存成了 UTF-16LE（如 zhedou.txt），
 * 直接按 UTF-8 讀會得到滿是空字節的亂碼、解析出 0 個字符，
 * 所以先按 BOM 判斷編碼。
 */
async function 讀取碼表文本(文件路徑: string): Promise<string> {
  const 字節 = new Uint8Array(await Bun.file(文件路徑).arrayBuffer())
  // BOM 判斷編碼；TextDecoder 原生支持 utf-16le / utf-16be，無需 Buffer 或手動字節對調
  if (字節.length >= 2 && 字節[0] === 0xff && 字節[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(字節.subarray(2))
  }
  if (字節.length >= 2 && 字節[0] === 0xfe && 字節[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(字節.subarray(2))
  }
  return new TextDecoder('utf-8').decode(字節).replace(/^﻿/, '')
}

/**
 * 取得某方案的碼表文本
 *
 * 本地 tables/ 裏有就直接用；没有就按方案 JSON 裏的 碼表下載鏈接 下載，
 * 並緩存到 .cache/tables/ 供後續重跑複用（`--refresh` 可強制重新拉取）。
 * @returns 碼表文本與來源説明；無法取得時返回 null
 */
async function 取得碼表文本(
  鍵名: string,
  下載鏈接: string | undefined,
  強制刷新: boolean
): Promise<{ 文本: string; 來源: string } | null> {
  const 本地路徑 = path.join(TABLES_DIR, `${鍵名}.txt`)
  if (await Bun.file(本地路徑).exists()) {
    return { 文本: await 讀取碼表文本(本地路徑), 來源: '本地' }
  }

  if (!下載鏈接) return null

  const 緩存路徑 = path.join(CACHE_DIR, `${鍵名}.txt`)
  if (!強制刷新 && (await Bun.file(緩存路徑).exists())) {
    return { 文本: await 讀取碼表文本(緩存路徑), 來源: '緩存' }
  }

  const 響應 = await 原生fetch(下載鏈接, { signal: AbortSignal.timeout(180_000) })
  if (!響應.ok) {
    throw new Error(`下載碼表失敗 HTTP ${響應.status}: ${下載鏈接}`)
  }
  // Bun.write 會自動建立上級目録
  await Bun.write(緩存路徑, await 響應.arrayBuffer())
  return { 文本: await 讀取碼表文本(緩存路徑), 來源: '線上' }
}

/** 計算碼表哈希（與 ProcessTablePage 的算法保持一致） */
function 計算碼表哈希(原始碼表: Map<number, [string, string, number]>): string {
  const 排序數據 = Array.from(原始碼表.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, [字符, 編碼]]) => `${字符}\t${編碼}`)
    .join('\n')
  // Bun.CryptoHasher 是標準 SHA-256，輸出與 crypto.subtle.digest 逐字節一致，
  // 但為同步 API，可省去 TextEncoder 與手寫 hex 轉換（不能用 Bun.hash，那不是 SHA-256）。
  const 哈希 = new Bun.CryptoHasher('sha256')
  哈希.update(排序數據)
  return 哈希.digest().toString('hex')
}

/** 各分析塊自己帶的時間戳字段，比對時一律忽略 */
const 時間戳字段 = new Set(['更新時間', '計算時間'])

/** 剥掉時間戳之後深比一份結果；用來判斷「這一塊到底變了没有」 */
function 内容相同(甲: unknown, 乙: unknown): boolean {
  // Bun.deepEquals 按键与值递归比较、与鍵順序無關，
  // 比 JSON.stringify 更稳（後者會因字段順序不同而誤判爲「變了」），也免去鍵名排序
  return Bun.deepEquals(去時間戳(甲), 去時間戳(乙))
}

function 去時間戳(值: unknown): unknown {
  if (Array.isArray(值)) return 值.map(去時間戳)
  if (值 && typeof 值 === 'object') {
    const 出: Record<string, unknown> = {}
    for (const k of Object.keys(值 as Record<string, unknown>)) {
      if (時間戳字段.has(k)) continue
      出[k] = 去時間戳((值 as Record<string, unknown>)[k])
    }
    return 出
  }
  return 值
}

// ---------------------------------------------------------------------------
// 對比頁新增的兩類摘要：字根手感、整句測評
// ---------------------------------------------------------------------------

/** 抓一次 nova-eval 語料並緩存到 .cache，避免每跑一次都重新下載 */
async function 取得nova語料(): Promise<{
  句子: string[]
  領域: string[]
  來源: string
}> {
  const 鏡像 = [
    'https://cdn.jsdelivr.net/gh/nova-ime/nova-eval@main/data/nova-eval.tsv',
    'https://raw.githubusercontent.com/nova-ime/nova-eval/main/data/nova-eval.tsv',
    'https://gcore.jsdelivr.net/gh/nova-ime/nova-eval@main/data/nova-eval.tsv',
  ]
  let 文本: string | null = null
  if (await Bun.file(語料緩存路徑).exists()) {
    文本 = await Bun.file(語料緩存路徑).text()
  } else {
    let 最後錯誤: unknown = null
    for (const 地址 of 鏡像) {
      try {
        const 響應 = await 原生fetch(地址, { signal: AbortSignal.timeout(180_000) })
        if (!響應.ok) {
          最後錯誤 = new Error(`HTTP ${響應.status}`)
          continue
        }
        文本 = await 響應.text()
        if (文本.trim()) {
          await Bun.write(語料緩存路徑, 文本)
          break
        }
        文本 = null
      } catch (錯誤) {
        最後錯誤 = 錯誤
      }
    }
    if (!文本) {
      throw new Error(
        `下載 nova-eval 失敗：${最後錯誤 instanceof Error ? 最後錯誤.message : String(最後錯誤)}`
      )
    }
  }
  const 解析 = 解析nova文本(文本)
  return {
    句子: 解析.句子,
    領域: 解析.領域,
    來源: 鏡像[0] as string,
  }
}

/** 全碼/簡碼兩套碼表 × 五個字頻來源的字根手感摘要 */
async function 計算字根手感摘要(
  處理結果: Awaited<ReturnType<typeof 碼表處理服務實例.處理原始碼表>>,
  選重鍵表: Record<string, string>
) {
  const 各字頻: Record<string, unknown> = {}
  for (const 來源 of 手感字頻來源列表) {
    const 字頻 = await loadCharFrequency(來源)
    各字頻[來源] = {
      全碼: 取手感分項摘要(診斷碼表手感(處理結果.全碼加選重鍵表, 字頻, 選重鍵表)),
      簡碼: 取手感分項摘要(診斷碼表手感(處理結果.簡碼加選重鍵表, 字頻, 選重鍵表)),
    }
  }
  return { 各字頻, 更新時間: new Date().toISOString() }
}

/** 整句測評摘要：固定 nova-eval 全量語料 + 内置模型 */
async function 計算整句摘要(
  處理結果: Awaited<ReturnType<typeof 碼表處理服務實例.處理原始碼表>>,
  選重鍵表: Record<string, string>,
  語料: { 句子: string[]; 領域: string[]; 來源: string },
  模型: Awaited<ReturnType<typeof 加載内置整句模型>>,
  當量表: Record<string, number>,
  delta表: Awaited<ReturnType<typeof 加載4gramDelta表>>
) {
  const [字頻, 詞頻] = await Promise.all([
    Bun.file(path.join(PUBLIC_DIR, 'data/charAbsoluteFrequencyZhihu.json')).json(),
    Bun.file(path.join(PUBLIC_DIR, 'data/wordAbsoluteFrequencySC.json')).json(),
  ])
  const 引擎 = 建立整句引擎(模型, 處理結果, 字頻, 詞頻)
  const 句準 = await 評估句準率(引擎.解碼器, 處理結果, 語料.句子, {
    上限: 語料.句子.length,
    每片毫秒: 1000,
    應中止: () => false,
    當量表,
    詞圖: 引擎.詞圖,
    領域: 語料.領域,
    delta表,
  })
  const 測評 = 計算整句測評(處理結果, 語料.句子, { 當量表, 選重鍵表 })
  const 元數據 = 計算語料元數據(語料.句子, 語料.領域)
  return 建立整句測評摘要({
    結果: 測評,
    句準,
    語料: {
      來源: 語料.來源,
      句數: 元數據.句數,
      字數: 元數據.字數,
      領域數: 元數據.領域數,
      哈希: 元數據.哈希,
    },
  })
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function main() {
  const 參數 = Bun.argv.slice(2)
  const 試運行 = 參數.includes('--dry-run')
  const 強制刷新 = 參數.includes('--refresh')
  const 指定方案 = 參數.filter(a => !a.startsWith('--'))

  const { existsSync } = await import('node:fs')
  if (!existsSync(SCHEMES_DIR)) {
    console.error(`❌ 找不到方案目録: ${SCHEMES_DIR}`)
    console.error('   請確保 yuhao-assess-data 與 yuhao-assess 在同一層目録')
    process.exit(1)
  }

  console.log('🚀 重算内置方案測評結果')
  console.log(`📂 碼表: ${TABLES_DIR}`)
  console.log(`📂 方案: ${SCHEMES_DIR}`)
  if (試運行) console.log('🧪 試運行模式，不寫入文件')
  console.log('')

  const 内置 = JSON.parse(
    await Bun.file(path.join(PUBLIC_DIR, 'settings/builtin-schemes.json')).text()
  )
  let 方案鍵名列表: string[] = 内置.schemes
    .filter((s: { enabled?: boolean }) => s.enabled)
    .map((s: { key: string }) => s.key)
  if (指定方案.length > 0) {
    方案鍵名列表 = 方案鍵名列表.filter(k => 指定方案.includes(k))
    if (方案鍵名列表.length === 0) {
      console.error(`❌ 指定的方案都不在啓用列表裏: ${指定方案.join(', ')}`)
      process.exit(1)
    }
  }

  const 已更新: string[] = []
  const 未變: string[] = []
  const 已跳過: Array<{ 方案: string; 原因: string }> = []

  console.log('📥 準備整句測評語料、模型與當量表…')
  const 語料 = await 取得nova語料()
  const [模型, delta表, 當量表] = await Promise.all([
    加載内置整句模型(),
    加載4gramDelta表(),
    loadEquivTable(),
  ])
  console.log(`   語料 ${語料.句子.length} 句`)

  for (const 鍵名 of 方案鍵名列表) {
    const 方案路徑 = path.join(SCHEMES_DIR, `${鍵名}.json`)

    if (!(await Bun.file(方案路徑).exists())) {
      已跳過.push({ 方案: 鍵名, 原因: '找不到方案 JSON' })
      continue
    }

    try {
      const 配置 = await Bun.file(方案路徑).json()
      const 碼表元數據 = 配置.碼表元數據 ?? {}
      const 選重鍵表 = 配置.方案參數?.選重鍵表 ?? 默認選重鍵表

      const 碼表 = await 取得碼表文本(鍵名, 配置.元數據?.碼表下載鏈接, 強制刷新)
      if (!碼表) {
        已跳過.push({
          方案: 鍵名,
          原因: 'tables/ 裏没有碼表，方案 JSON 也没有 元數據.碼表下載鏈接',
        })
        continue
      }

      const { rawCodeTable } = await 碼表處理服務實例.解析原始碼表文本(
        碼表.文本,
        碼表元數據.分隔符 ?? '空格',
        碼表元數據.第一列類型 ?? '字符'
      )
      const 處理結果 = await 碼表處理服務實例.處理原始碼表(rawCodeTable, {
        最大碼長: 配置.方案參數.最大碼長,
        編碼終止指示符列表: 配置.方案參數.編碼終止指示符列表,
      })

      if (處理結果.全碼表.size === 0) {
        已跳過.push({ 方案: 鍵名, 原因: '碼表解析出 0 個字符（編碼或分隔符設置可能不對）' })
        continue
      }

      // 五項測評全交給 CLI 那支 runAllAnalyses，與 `bun cli` 同一條路；
      // 這裏不再自己拼速度當量與鍵位熱力，免得兩邊慢慢長歪。
      const 測評結果 = await runAllAnalyses({
        processedCodeTable: 處理結果,
        maxCodeLength: 配置.方案參數.最大碼長,
        選重鍵表,
        簡碼效率N值列表,
        // 批次重算不需逐步進度，API 要求傳入故保留空回調
        onStepStart: () => {
          /* 批次模式忽略 */
        },
        onStepDone: () => {
          /* 批次模式忽略 */
        },
      })

      const 手感起 = Date.now()
      const 字根手感 = await 計算字根手感摘要(處理結果, 選重鍵表)
      const 整句起 = Date.now()
      const 整句測評 = await 計算整句摘要(處理結果, 選重鍵表, 語料, 模型, 當量表, delta表)
      console.log(
        `   ⏱ 字根手感 ${((整句起 - 手感起) / 1000).toFixed(1)}s，整句測評 ${((Date.now() - 整句起) / 1000).toFixed(1)}s`
      )
      const 完整測評 = { ...測評結果, 字根手感, 整句測評 }

      const 舊值 = 配置.測評結果?.速度當量分析?.繁簡聯合字頻全碼速度當量
      const 新值 = 測評結果.速度當量分析?.繁簡聯合字頻全碼速度當量 as number
      const 差值 = typeof 舊值 === 'number' ? 新值 - 舊值 : NaN

      // 逐塊比對：算出來和存檔一樣就把舊的那一塊原樣留下（連它的時間戳一起），
      // 這樣没變的方案文件連一個字節都不會動。
      const 舊測評 = (配置.測評結果 ?? {}) as Record<string, unknown>
      const 新測評: Record<string, unknown> = { ...完整測評 }
      const 變了的塊: string[] = []
      for (const 塊名 of Object.keys(新測評)) {
        if (内容相同(舊測評[塊名], 新測評[塊名])) {
          新測評[塊名] = 舊測評[塊名]
        } else {
          變了的塊.push(塊名)
        }
      }
      let 有變 = 變了的塊.length > 0
      配置.測評結果 = { ...舊測評, ...新測評 }
      配置.方案參數.選重鍵表 = 選重鍵表
      const 新碼表元數據 = {
        ...碼表元數據,
        // 把實際解析時用到的那兩個值寫回去。只寫哈希與字數、把這兩格留空的話，
        // 方案 JSON 裏就是一份「有碼表元數據但没有分隔符」的半成品，而
        // `驗證方案` 見到 碼表元數據 存在就要求分隔符合法——於是整個方案
        // 在前端被靜靜濾掉，下拉選單裏根本不出現（2026-10-06 魔靈與瀟明就是這樣）。
        分隔符: 碼表元數據.分隔符 ?? '空格',
        第一列類型: 碼表元數據.第一列類型 ?? '字符',
        哈希值: 計算碼表哈希(rawCodeTable),
        總字符數: 處理結果.全碼表.size,
      }
      if (!内容相同(配置.碼表元數據, 新碼表元數據)) 有變 = true
      配置.碼表元數據 = 新碼表元數據

      // 只有真的算出不同的數纔動 更新時間，否則整個文件保持原樣
      if (有變) 配置.元數據.更新時間 = new Date().toISOString()

      const 新文本 = JSON.stringify(配置, null, 2) + '\n'
      const 落盤 = 有變 && 新文本 !== (await Bun.file(方案路徑).text())
      if (!試運行 && 落盤) await Bun.write(方案路徑, 新文本)

      const 差值文字 = Number.isNaN(差值)
        ? '（無舊值）'
        : `${差值 >= 0 ? '+' : ''}${差值.toFixed(4)}`
      console.log(
        `${有變 ? '✅' : '⚪️'} ${鍵名.padEnd(14)} ${碼表.來源.padEnd(2)} ${處理結果.全碼表.size.toString().padStart(7)} 字  ` +
          `繁簡聯合全碼當量 ${新值.toFixed(4)}  ${差值文字}` +
          (有變 ? '  改了：' + 變了的塊.join('、') : '  （無變化，未改動文件）')
      )
      if (有變) 已更新.push(鍵名)
      else 未變.push(鍵名)
    } catch (錯誤) {
      已跳過.push({ 方案: 鍵名, 原因: 錯誤 instanceof Error ? 錯誤.message : String(錯誤) })
    }
  }

  console.log('')
  console.log(
    `🎉 完成：更新 ${已更新.length} 個，無變化 ${未變.length} 個，跳過 ${已跳過.length} 個`
  )
  if (已跳過.length > 0) {
    console.log('')
    console.log('⚠️  以下方案未重算，存檔數值仍是舊口徑：')
    for (const { 方案, 原因 } of 已跳過) {
      console.log(`   ${方案.padEnd(14)} ${原因}`)
    }
    console.log('')
    console.log('💡 修法：確認方案 JSON 中 元數據.碼表下載鏈接 指向的碼表可正常下載，然後重跑')
  }
  if (!試運行 && 已更新.length > 0) {
    console.log('')
    console.log('💡 接下來：把更新後的方案 JSON 同步到本站 public/schemes/ 並提交部署')
  }
  // 讓出主線程() 用的 MessageChannel 會拖住事件循環，算完要顯式退出
  process.exit(0)
}

main().catch(錯誤 => {
  console.error('❌ 重算失敗:', 錯誤)
  process.exit(1)
})
