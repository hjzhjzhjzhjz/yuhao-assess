#!/usr/bin/env bun
/**
 * 靜態文件服務器（Bun.serve），替代 `vite preview`。
 *
 * 職責：
 *   - 從 dist/ 提供構建產物，Bun.file 自動帶正確 MIME
 *   - SPA 路由回退：未知路徑返回 index.html，讓 React Router 接管
 *   - 路徑遍歷防護：拒絕 .. 越界
 *
 * 用法：
 *   bun scripts/serve.mjs                     # 默認端口 4173
 *   PORT=4319 bun scripts/serve.mjs           # 指定端口
 *   bun scripts/serve.mjs 4319                # 也可位置參數
 *
 * 作為模塊導入（dev.mjs / e2e 复用）：
 *   import { 啟動服務 } from './serve.mjs'
 *   const 服務 = await 啟動服務({ 端口: 4173,  quiet: true })
 *   await 服務.stop()
 */

import path from 'node:path'

const 根目錄 = path.resolve(import.meta.dir, '..')
const 產物目錄 = path.join(根目錄, 'dist')

/** 判斷是否為文件或 SPA 路由，返回要服務的實際文件路徑。 */
function 解析路徑(路径名) {
  let 解碼後
  try {
    解碼後 = decodeURIComponent(路径名)
  } catch {
    return null
  }
  const 目標 = path.normalize(path.join(產物目錄, 解碼後))
  // 路徑遍歷防護：必須仍在產物目錄內
  if (!目標.startsWith(產物目錄 + path.sep) && 目標 !== 產物目錄) return null
  return 目標
}

export async function 啟動服務({ 端口 = 4173, quiet = false } = {}) {
  const 服務 = Bun.serve({
    port: 端口,
    async fetch(req) {
      const url = new URL(req.url)
      const 目標 = 解析路徑(url.pathname)

      if (目標) {
        const 文件 = Bun.file(目標)
        if (await 文件.exists()) {
          // 精確匹配到文件，直接返回（Bun.file 自帶 Content-Type）
          return new Response(文件)
        }
      }

      // SPA fallback：無擴展名的路由返回 index.html
      if (!path.extname(url.pathname)) {
        const 首頁 = Bun.file(path.join(產物目錄, 'index.html'))
        if (await 首頁.exists()) return new Response(首頁)
      }

      return new Response('Not Found', { status: 404 })
    },
  })

  if (!quiet) {
    console.log(`[serve] 靜態服務已啟動：http://localhost:${服務.port}/  (dist/)`)
  }
  return 服務
}

// 直接執行時啟動（preview / e2e）
if (import.meta.main) {
  const 端口 = Number(process.argv[2] || process.env.PORT || 4173)
  const 服務 = await 啟動服務({ 端口 })
  const 關閉 = () => {
    服務.stop()
    process.exit(0)
  }
  process.on('SIGINT', 關閉)
  process.on('SIGTERM', 關閉)
}
