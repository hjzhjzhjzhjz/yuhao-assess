/**
 * 分析 Worker 的主線程客户端
 *
 * 只做三件事：懶加載 worker、給請求配 id、把進度/結果/錯誤路由回對應的 Promise。
 * 真實計算全在 `src/workers/analysis.worker.ts`，這裏不碰任何業務邏輯。
 */

import { 公開路徑 } from '@/utils/publicPath'
import type { Worker回應, Worker請求 } from './workerTypes'

interface 待回覆 {
  解決: (值: unknown) => void
  拒絶: (錯: Error) => void
  進度?: (完成: number, 總: number, 名稱: string) => void
}

let 實例: Worker | null = null
let 序號 = 0
let 建立失敗 = false
const 等待 = new Map<number, 待回覆>()

function 取實例(): Worker | null {
  if (建立失敗) return null
  if (實例) return 實例
  try {
    // Bun.build 保留 src/workers/ 的相對目録，入口産物落在 assets/workers/
    const w = new Worker(公開路徑('/assets/workers/analysis.worker.js'), { type: 'module' })
    w.onmessage = (事件: MessageEvent<Worker回應>) => {
      const 消息 = 事件.data
      const 項 = 等待.get(消息.id)
      if (消息.類型 === 'progress') {
        項?.進度?.(消息.完成, 消息.總, 消息.名稱)
        return
      }
      等待.delete(消息.id)
      if (!項) return
      if (消息.類型 === 'done') 項.解決(消息.結果)
      else 項.拒絶(new Error(消息.訊息))
    }
    w.onerror = 事件 => {
      const 錯 = new Error(事件.message || 'Worker 執行失敗')
      for (const 項 of 等待.values()) 項.拒絶(錯)
      等待.clear()
      實例?.terminate()
      實例 = null
    }
    實例 = w
    return w
  } catch {
    建立失敗 = true
    return null
  }
}

/** Worker 能不能用：不能用時呼叫方退回主線程舊路徑 */
export function worker可用(): boolean {
  return 取實例() !== null
}

export function 請求Worker<T, 請求型 extends Worker請求 = Worker請求>(
  請求: 請求型,
  進度?: (完成: number, 總: number, 名稱: string) => void
): Promise<T> {
  const w = 取實例()
  if (!w) return Promise.reject(new Error('Worker 不可用'))
  const id = ++序號
  return new Promise<T>((解決, 拒絶) => {
    等待.set(id, { 解決: 解決 as (值: unknown) => void, 拒絶, 進度 })
    w.postMessage({ ...請求, id })
  })
}

/** 告訴 worker 中止當前那一輪（解碼每 40ms 讓出時會查到） */
export function 中止Worker(): void {
  取實例()?.postMessage({ 類型: 'abort' })
}
