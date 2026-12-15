#!/usr/bin/env bun
/**
 * 用 Bun 自帶 bundler（Bun.build）構建前端，替代 Vite/Rolldown 做生產打包。
 *
 * Vite 在這裡做了四件事，本腳本逐一用 Bun 原生能力對齊：
 *   1. TSX/JSX 轉譯 + 依賴打包 + 懶加載分塊  → Bun.build(splitting: true)
 *   2. `import.meta.env.BASE_URL` 注入         → define
 *   3. CSS 從 JS import 後分離為 .css          → Bun.build 的 CSS asset（naming 函數保證 .css 後綴）
 *   4. index.html 的 %BASE_URL% 替換 + 自動注入 script/link → 本腳本組裝
 *
 * 另外把 public/ 靜態資源複製到 dist（favicon、manifest 等），與 Vite 行為一致。
 *
 * 用法：
 *   bun scripts/build-bun.mjs
 *   BASE_PATH=/yuhao-assess/ bun scripts/build-bun.mjs
 *
 * 作為模塊導入（dev.mjs 復用）：
 *   import { 構建 } from './build-bun.mjs'
 *   await 構建({ 基座: '/', minify: false, quiet: true })
 */

import path from 'node:path'
import { 生成方案索引 } from './生成方案索引.mjs'

const 根目錄 = path.resolve(import.meta.dir, '..')
const 源碼目錄 = path.join(根目錄, 'src')
const 公眾目錄 = path.join(根目錄, 'public')
const 輸出目錄 = path.join(根目錄, 'dist')

/** 取文件的 gzip 後字節數，用來判斷 wasm-opt 是否真的變小 */
async function gzip大小(檔案) {
  const 位元組 = await 檔案.arrayBuffer()
  return new Response(new Blob([位元組]).stream().pipeThrough(new CompressionStream('gzip')))
    .arrayBuffer()
    .then(b => b.byteLength)
}

/**
 * 沿入口收集靜態 import 的 JS chunk（modulepreload 用，避免多一輪請求往返）。
 * 只跟靜態 import；動態 import 的頁面/彈窗不預載，保持按需加載。
 */
async function 收集靜態依賴(入口檔名, 目錄) {
  const 已訪問 = new Set()
  const 隊列 = [入口檔名]
  while (隊列.length) {
    const 檔名 = 隊列.shift()
    if (已訪問.has(檔名)) continue
    已訪問.add(檔名)
    const 路徑 = path.join(目錄, 檔名)
    if (!(await Bun.file(路徑).exists())) continue
    const 代碼 = await Bun.file(路徑).text()
    for (const 匹配 of 代碼.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) {
      if (!已訪問.has(匹配[1])) 隊列.push(匹配[1])
    }
  }
  return [...已訪問]
}

/**
 * 執行一次構建。
 * @param {{ 基座?: string, 站點源?: string, minify?: boolean, quiet?: boolean }} 選項
 * @returns {Promise<{ 入口腳本: string, 樣式文件: string[], 產物數: number }>}
 */
export async function 構建({
  基座 = '/',
  站點源 = Bun.env.SITE_URL || 'https://hjzhjzhjzhjz.github.io',
  minify = true,
  quiet = false,
} = {}) {
  const 記錄 = 訊息 => {
    if (!quiet) console.log('[build-bun]', 訊息)
  }
  if (!基座.endsWith('/')) 基座 += '/'
  // 站點絕對地址（canonical / og:url / robots / sitemap 用）
  const 站點基址 = new URL(基座, 站點源.endsWith('/') ? 站點源 : `${站點源}/`).href

  // ─── 1. 清空輸出目錄 ──────────────────────────────────────────────────────
  await Bun.$`rm -rf ${輸出目錄}`.quiet()
  await Bun.write(path.join(輸出目錄, '.gitkeep'), '')

  // ─── 2. Bun.build 打包 ────────────────────────────────────────────────────
  記錄(`開始打包，BASE_URL = ${基座}`)
  const 結果 = await Bun.build({
    // Worker 作爲獨立入口打包，產物固定爲 assets/analysis.worker.js
    // （Bun.build 的入口產物不帶 hash，客戶端才能用穩定 URL 新建 Worker）
    entrypoints: [
      path.join(源碼目錄, 'main.tsx'),
      path.join(源碼目錄, 'workers', 'analysis.worker.ts'),
    ],
    outdir: path.join(輸出目錄, 'assets'),
    target: 'browser',
    format: 'esm',
    splitting: true,
    minify,
    // 與 Vite 默認生產構建一致，不輸出 sourcemap（體積更小）
    sourcemap: 'none',
    // Vite 會在構建時注入 BASE_URL；Bun 用 define 對齊
    define: {
      'import.meta.env.BASE_URL': JSON.stringify(基座),
      // Vite 構建時會注入這些內置環境變量；Bun 需逐個 define 對齊
      'import.meta.env.DEV': minify ? 'false' : 'true',
      'import.meta.env.PROD': minify ? 'true' : 'false',
      'import.meta.env.MODE': JSON.stringify(minify ? 'production' : 'development'),
      'process.env.NODE_ENV': JSON.stringify(minify ? 'production' : 'development'),
    },
    // 函数式命名：Bun 會自動把 CSS asset 命名為 .css，其餘為 .js
    naming: (name, 後綴) => {
      if (name.endsWith('.css') || 後綴 === 'css') return '[name]-[hash].css'
      return '[name]-[hash].js'
    },
  })

  if (!結果.success) {
    const 錯誤 = 結果.logs.map(l => l.message).join('\n')
    throw new Error('構建失敗：\n' + 錯誤)
  }

  let 入口腳本 = null
  const 樣式文件 = []
  for (const 產物 of 結果.outputs) {
    // 用 path.basename 而非 split('/')：Windows 上產物路徑是反斜杠，
    // split('/') 取不到檔名，會把整條絕對路徑當成檔名拼進 index.html 的 href/src。
    const 檔名 = path.basename(產物.path)
    // 有兩個入口後不能只看 kind：worker.js 也是 entry-point，
    // index.html 要注入的必須是主入口 main.js。
    if (產物.kind === 'entry-point' && 檔名 === 'main.js') 入口腳本 = 檔名
    if (產物.kind === 'asset' && 檔名.endsWith('.css')) 樣式文件.push(檔名)
  }
  if (!入口腳本) throw new Error('未找到入口 JS 產物')
  記錄(`打包完成：${結果.outputs.length} 個產物，入口 ${入口腳本}，樣式 ${樣式文件.length} 個`)

  // ─── 3. 組裝 index.html ───────────────────────────────────────────────────
  let html = await Bun.file(path.join(根目錄, 'index.html')).text()
  html = html.replaceAll('%SITE_URL%', 站點基址).replaceAll('%BASE_URL%', 基座)
  const cssLinks = 樣式文件
    .map(f => `    <link rel="stylesheet" href="${基座}assets/${f}" />`)
    .join('\n')
  const 靜態依賴 = await 收集靜態依賴(入口腳本, path.join(輸出目錄, 'assets'))
  const 預載鏈接 = 靜態依賴
    .map(f => `    <link rel="modulepreload" crossorigin href="${基座}assets/${f}" />`)
    .join('\n')
  const 頭部資源 = [預載鏈接, cssLinks].filter(Boolean).join('\n')
  if (頭部資源) html = html.replace('</head>', `  ${頭部資源}\n  </head>`)
  html = html.replace(
    /<script type="module" src="\/src\/main\.tsx"><\/script>/,
    `<script type="module" src="${基座}assets/${入口腳本}"></script>`
  )
  await Bun.write(path.join(輸出目錄, 'index.html'), html)
  記錄('index.html 已組裝（%BASE_URL% 替換 + script/link 注入）')

  // ─── 3.5. 複製指標包的 wasm ───────────────────────────────────────────────
  // `@forfudan/yuhao-metrics` 的 web glue 用 `new URL('yuhao_metrics_bg.wasm', import.meta.url)`
  // 取二進制；打包後 import.meta.url 指向 assets/ 裏的 chunk，所以文件必須落在 dist/assets/。
  // Bun.build 不會把 `new URL(..., import.meta.url)` 當資源產物吐出來，漏了就是線上 404
  // （靜態重碼、鍵位熱力、原地重算全都會報「WASM 加載失敗」）。
  const wasm源 = path.join(
    根目錄,
    'node_modules',
    '@forfudan',
    'yuhao-metrics',
    'wasm',
    'yuhao_metrics_bg.wasm'
  )
  if (await Bun.file(wasm源).exists()) {
    const 暫存 = path.join(輸出目錄, 'assets', '.wasm-opt-tmp.wasm')
    let 選用壓縮版 = false
    try {
      /* wasm-opt 收緊體積（O3 + strip debug/producers）。這份 wasm 本身已是 Rust release
         產物，收益很小（gzip 約 119 KB → 118 KB）；所以加一道 gzip 比較守衛——只有真的
         變小才用壓縮版，避免包升級後反而被 wasm-opt 撐大。binaryen 是 devDependency，
         沒裝到就靜默跳過，不讓構建失敗。 */
      const binaryen = path.join(根目錄, 'node_modules', 'binaryen', 'bin', 'wasm-opt')
      if (await Bun.file(binaryen).exists()) {
        const 進程 = Bun.spawn(
          [
            process.execPath,
            binaryen,
            wasm源,
            '-O3',
            '--strip-debug',
            '--strip-producers',
            '-o',
            暫存,
          ],
          { stdout: 'ignore', stderr: 'pipe' }
        )
        if ((await 進程.exited) === 0) {
          const [原大小, 壓縮大小] = await Promise.all([
            gzip大小(Bun.file(wasm源)),
            gzip大小(Bun.file(暫存)),
          ])
          選用壓縮版 = 壓縮大小 < 原大小
          記錄(
            選用壓縮版
              ? `wasm-opt 生效：gzip ${原大小} → ${壓縮大小} B`
              : `wasm-opt 無收益（gzip ${原大小} → ${壓縮大小} B），用原始 wasm`
          )
        } else {
          記錄('⚠️ wasm-opt 失敗，用原始 wasm')
        }
      }
    } catch (錯誤) {
      記錄(`⚠️ wasm-opt 跳過：${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`)
    }
    const 最終源 = 選用壓縮版 ? 暫存 : wasm源
    await Bun.write(path.join(輸出目錄, 'assets', 'yuhao_metrics_bg.wasm'), Bun.file(最終源))
    if (await Bun.file(暫存).exists()) await Bun.$`rm -f ${暫存}`.quiet()
    記錄('已複製 yuhao_metrics_bg.wasm 到 assets/')
  } else {
    記錄('⚠️ 找不到 @forfudan/yuhao-metrics 的 wasm：先 bun install，否則線上會 404')
  }

  // ─── 4. 複製 public/ 靜態資源 ─────────────────────────────────────────────
  // 先從 public/schemes/*.json 重新生成方案索引，確保索引和方案文件不會脫節
  try {
    const 索引結果 = await 生成方案索引({ quiet: true })
    記錄(`方案索引已生成：${索引結果.數量} 個`)
  } catch (錯誤) {
    記錄(`⚠️ 方案索引生成失敗：${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`)
  }
  let 複製數 = 0
  const glob = new Bun.Glob('**/*')
  for await (const 相對路徑 of glob.scan({ cwd: 公眾目錄, dot: true, onlyFiles: true })) {
    if (相對路徑 === 'index.html') continue
    const 源路徑 = path.join(公眾目錄, 相對路徑)
    if (相對路徑 === 'robots.txt' || 相對路徑 === 'sitemap.xml') {
      // 這兩個是站點絕對地址模板，替換 %SITE_URL%
      const 文本 = (await Bun.file(源路徑).text()).replaceAll('%SITE_URL%', 站點基址)
      await Bun.write(path.join(輸出目錄, 相對路徑), 文本)
    } else {
      await Bun.write(path.join(輸出目錄, 相對路徑), Bun.file(源路徑))
    }
    複製數++
  }
  記錄(`靜態資源已複製：${複製數} 個文件`)

  if (!quiet) console.log('[build-bun] ✅ 構建完成，產物在 dist/')
  return { 入口腳本, 樣式文件, 產物數: 結果.outputs.length }
}

// 直接執行時構建（CI / package.json build）
if (import.meta.main) {
  const 基座 = Bun.env.BASE_PATH || '/'
  try {
    await 構建({ 基座, minify: true })
  } catch (錯誤) {
    console.error('[build-bun]', 錯誤 instanceof Error ? 錯誤.message : 錯誤)
    process.exit(1)
  }
}
