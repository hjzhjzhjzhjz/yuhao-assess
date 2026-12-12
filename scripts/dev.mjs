#!/usr/bin/env bun
/**
 * 開發服務器，替代 `vite dev`。
 *
 * 職責：
 *   - 首次啟動時構建（不壓縮，保留 DEV 環境）
 *   - 監控 src/、index.html、public/ 的文件變化
 *   - 變化後自動重建並通過 SSE 通知瀏覽器刷新
 *
 * 用法：
 *   bun scripts/dev.mjs
 *   PORT=3000 bun scripts/dev.mjs
 */

import path from 'node:path'
import { 構建 } from './build-bun.mjs'

const 根目錄 = path.resolve(import.meta.dir, '..')
const 源碼目錄 = path.join(根目錄, 'src')
const 公眾目錄 = path.join(根目錄, 'public')
const 首頁路徑 = path.join(根目錄, 'index.html')
const 產物目錄 = path.join(根目錄, 'dist')
const 端口 = Number(Bun.env.PORT || 3000)
const 基座 = Bun.env.BASE_PATH || '/'

// ─── 監控文件 mtime（輪詢，跨平台穩定）───────────────────────────────────────
const 監控後綴 = new Set(['.ts', '.tsx', '.css', '.json', '.html'])

async function 收集簽名() {
  const 簽名 = new Map()
  const 掃描 = async 目錄 => {
    const glob = new Bun.Glob('**/*')
    for await (const 相對 of glob.scan({ cwd: 目錄, dot: false, onlyFiles: true })) {
      if (!監控後綴.has(path.extname(相對))) continue
      const 全路徑 = path.join(目錄, 相對)
      簽名.set(全路徑, (await Bun.file(全路徑).stat()).mtimeMs)
    }
  }
  await 掃描(源碼目錄)
  await 掃描(公眾目錄)
  簽名.set(首頁路徑, (await Bun.file(首頁路徑).stat()).mtimeMs)
  return 簽名
}

function 簽名不同(甲, 乙) {
  if (甲.size !== 乙.size) return true
  for (const [k, v] of 甲) if (乙.get(k) !== v) return true
  return false
}

let 舊簽名 = await 收集簽名()

// ─── 首次構建 ────────────────────────────────────────────────────────────────
console.log('[dev] 首次構建中...')
await 構建({ 基座, minify: false, quiet: true })
console.log('[dev] 首次構建完成')

// ─── SSE 客戶端集合 ─────────────────────────────────────────────────────────
const 客戶端 = new Set()

function 通知刷新() {
  for (const 控制 of 客戶端) {
    try {
      控制.enqueue('data: reload\n\n')
    } catch {
      客戶端.delete(控制)
    }
  }
}

// 注入到 HTML 的自動刷新腳本
const 刷新腳本 = `<script>
(function(){
  try {
    var es = new EventSource('/__dev_reload');
    es.onmessage = function(e){ if(e.data==='reload') location.reload(); };
  } catch(e){}
})();
</script>`

// ─── 啟動服務（帶 SSE 與刷新注入）────────────────────────────────────────────
// SSE 端點用 Bun.serve 的 routes 聲明式註冊，從靜態文件的 fetch 分支裏拆出來
const 服務 = Bun.serve({
  port: 端口,
  routes: {
    '/__dev_reload': req =>
      new Response(
        new ReadableStream({
          start(控制) {
            客戶端.add(控制)
            req.signal?.addEventListener('abort', () => 客戶端.delete(控制))
          },
          cancel(控制) {
            客戶端.delete(控制)
          },
        }),
        {
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          },
        }
      ),
  },
  async fetch(req) {
    const url = new URL(req.url)

    // 靜態文件（沿用 serve.mjs 的路徑解析邏輯）
    let 解碼後
    try {
      解碼後 = decodeURIComponent(url.pathname)
    } catch {
      return new Response('Bad Request', { status: 400 })
    }
    const 目標 = path.normalize(path.join(產物目錄, 解碼後))
    if (!目標.startsWith(產物目錄 + path.sep) && 目標 !== 產物目錄) {
      return new Response('Forbidden', { status: 403 })
    }

    const 文件 = Bun.file(目標)
    if (await 文件.exists()) {
      // HTML 注入刷新腳本
      if (文件.type?.includes('text/html')) {
        let html = await 文件.text()
        html = html.replace('</body>', `  ${刷新腳本}\n  </body>`)
        return new Response(html, {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
        })
      }
      return new Response(文件, { headers: { 'Cache-Control': 'no-cache' } })
    }

    // SPA fallback
    if (!path.extname(url.pathname)) {
      const 首頁 = Bun.file(path.join(產物目錄, 'index.html'))
      if (await 首頁.exists()) {
        let html = (await 首頁.text()).replace('</body>', `  ${刷新腳本}\n  </body>`)
        return new Response(html, {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
        })
      }
    }
    return new Response('Not Found', { status: 404 })
  },
})

console.log(`[dev] 開發服務器就緒：http://localhost:${服務.port}/  (自動刷新已啟用)`)

// ─── 輪詢變化 → 重建 → 通知 ─────────────────────────────────────────────────
let 重建中 = false
const 定時器 = setInterval(async () => {
  if (重建中) return
  try {
    const 新簽名 = await 收集簽名()
    if (!簽名不同(舊簽名, 新簽名)) return
    舊簽名 = 新簽名
    重建中 = true
    console.log('[dev] 檢測到文件變化，重建中...')
    const t = Bun.nanoseconds()
    try {
      await 構建({ 基座, minify: false, quiet: true })
      console.log(
        `[dev] 重建完成 (${((Bun.nanoseconds() - t) / 1e6).toFixed(0)}ms)，通知瀏覽器刷新`
      )
      通知刷新()
    } catch (錯誤) {
      console.error('[dev] 重建失敗：', 錯誤 instanceof Error ? 錯誤.message : 錯誤)
    } finally {
      重建中 = false
    }
  } catch {
    /* 掃描期間文件可能正在寫入，忽略 */
  }
}, 500)

const 關閉 = () => {
  clearInterval(定時器)
  服務.stop()
  process.exit(0)
}
process.on('SIGINT', 關閉)
process.on('SIGTERM', 關閉)
