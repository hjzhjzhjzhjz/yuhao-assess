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
 *   VITE_BASE=/yuhao-assess/ bun scripts/build-bun.mjs
 */

const 根目錄 = import.meta.dir + '/..'
const 源碼目錄 = 根目錄 + '/src'
const 公眾目錄 = 根目錄 + '/public'
const 輸出目錄 = 根目錄 + '/dist'
const BASE = process.env.VITE_BASE || '/'
const 基座 = BASE.endsWith('/') ? BASE : BASE + '/'

function 記錄(訊息) {
  console.log('[build-bun]', 訊息)
}

// ─── 1. 清空輸出目錄 ────────────────────────────────────────────────────────
await Bun.$`rm -rf ${輸出目錄}`.quiet()
await Bun.write(輸出目錄 + '/.gitkeep', '')

// ─── 2. Bun.build 打包 ──────────────────────────────────────────────────────
記錄(`開始打包，BASE_URL = ${基座}`)
const 結果 = await Bun.build({
  entrypoints: [源碼目錄 + '/main.tsx'],
  outdir: 輸出目錄 + '/assets',
  target: 'browser',
  format: 'esm',
  splitting: true,
  minify: true,
  // 與 Vite 默認生產構建一致，不輸出 sourcemap（體積更小）
  sourcemap: 'none',
  // Vite 會在構建時注入 BASE_URL；Bun 用 define 對齊
  define: {
    'import.meta.env.BASE_URL': JSON.stringify(基座),
    // Vite 構建時會注入這些內置環境變量；Bun 需逐個 define 對齊
    'import.meta.env.DEV': 'false',
    'import.meta.env.PROD': 'true',
    'import.meta.env.MODE': JSON.stringify('production'),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  // 函数式命名：Bun 會自動把 CSS asset 命名為 .css，其餘為 .js
  naming: (name, 後綴) => {
    if (name.endsWith('.css') || 後綴 === 'css') return '[name]-[hash].css'
    return '[name]-[hash].js'
  },
})

if (!結果.success) {
  console.error('[build-bun] 構建失敗：')
  for (const 日誌 of 結果.logs) console.error(' ', 日誌.level, 日誌.message)
  process.exit(1)
}

// 收集入口 JS 與 CSS 產物路径（相对 dist/assets）
let 入口腳本 = null
const 樣式文件 = []
for (const 產物 of 結果.outputs) {
  const 檔名 = 產物.path.split('/').pop()
  if (產物.kind === 'entry-point' && 檔名.endsWith('.js')) 入口腳本 = 檔名
  if (產物.kind === 'asset' && 檔名.endsWith('.css')) 樣式文件.push(檔名)
}
if (!入口腳本) {
  console.error('[build-bun] 未找到入口 JS 產物')
  process.exit(1)
}
記錄(`打包完成：${結果.outputs.length} 個產物，入口 ${入口腳本}，樣式 ${樣式文件.length} 個`)

// ─── 3. 組裝 index.html ─────────────────────────────────────────────────────
let html = await Bun.file(根目錄 + '/index.html').text()
// 替換 Vite 的 %BASE_URL% 模板變量
html = html.replaceAll('%BASE_URL%', 基座)
// 注入 CSS link（放在 </head> 前）
const cssLinks = 樣式文件.map(f => `    <link rel="stylesheet" href="${基座}assets/${f}" />`).join('\n')
if (cssLinks) html = html.replace('</head>', `  ${cssLinks}\n  </head>`)
// 把 Vite 的 <script src="/src/main.tsx"> 換成打包后的入口
html = html.replace(
  /<script type="module" src="\/src\/main\.tsx"><\/script>/,
  `<script type="module" src="${基座}assets/${入口腳本}"></script>`
)
await Bun.write(輸出目錄 + '/index.html', html)
記錄('index.html 已組裝（%BASE_URL% 替換 + script/link 注入）')

// ─── 4. 複製 public/ 靜態資源 ───────────────────────────────────────────────
const 公眾存在 = await Bun.file(公眾目錄 + '/index.html').exists()
let 複製數 = 0
const glob = new Bun.Glob('**/*')
for await (const 相對路徑 of glob.scan({ cwd: 公眾目錄, dot: true, onlyFiles: true })) {
  // favicon、manifest 等；跳過可能存在的舊 index.html（我們已自己生成）
  if (相對路徑 === 'index.html') continue
  const 來源 = 公眾目錄 + '/' + 相對路徑
  const 目標 = 輸出目錄 + '/' + 相對路徑
  await Bun.write(目標, Bun.file(來源))
  複製數++
}
記錄(`靜態資源已複製：${複製數} 個文件`)

console.log('[build-bun] ✅ 構建完成，產物在 dist/')
