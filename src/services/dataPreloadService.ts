import { getWasmModule } from '@forfudan/yuhao-metrics'
import { getDefaultStore } from 'jotai'
import type { 字符集數據型别 } from '../atoms/charset'
import { 字符集數據原子狀態 } from '../atoms/charset'
import { 加載JSON數據文件 } from '../utils/data-loader'
import { 公開路徑 } from '../utils/publicPath'
import { 字頻表服務類别 } from './charFrequencyService'

/** 僅開發環境輸出預加載日誌，生産環境保持控制台安靜 */
const 調試日誌 = (...參數: unknown[]): void => {
  if (import.meta.env.DEV) console.log(...參數)
}

/**
 * 數據預加載服務（按路由加載）
 *
 * 之前是應用一啓動就把字頻、字符集、WASM 和字頻擴展全塞進首屏，首頁什麽都不算
 * 也要背約 400 KB（gzip）。現在改爲：
 *  - 首頁（/）：什麽都不預加載，只留方案索引；
 *  - 分析頁（/analysis：重碼、速度、鍵位熱力、簡碼效率、字根手感 / 方案對比）：空閒時預取 WASM；
 *  - 整句頁（/sentence）：空閒時預載全部字頻，並預取整句模型與 4-gram delta 表。
 * 各頁真正計算時仍會按需加載數據，這裏只是讓首輪等待更短，失敗不影響功能。
 */
export class 數據預加載服務類别 {
  /**
   * 加載字符集數據
   * 可被外部調用的公開方法
   */
  static async 加載字符集數據(): Promise<void> {
    const store = getDefaultStore()
    const existing = store.get(字符集數據原子狀態)
    if (existing) return

    const data = await 加載JSON數據文件<字符集數據型别>('charsets.json')
    store.set(字符集數據原子狀態, data)
  }

  /**
   * 按路由決定要預加載什麽。由 MainLayout 在路由變化時調用。
   */
  static 按路由預加載(路徑: string): void {
    const [路徑名, 查詢 = ''] = 路徑.split('?')
    if (路徑名 === '/') return
    if (路徑名 === '/sentence' || (路徑名 === '/analysis' && 查詢.includes('tab=sentence'))) {
      this.空閒時(() => void this.預加載整句資源())
      return
    }
    this.空閒時(() => void this.預加載WASM())
  }

  /** 瀏覽器空閒時執行；不支持 requestIdleCallback 時延遲 1.5 秒 */
  private static 空閒時(任務: () => void): void {
    if (typeof window === 'undefined') return
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(
        () => {
          任務()
        },
        { timeout: 3000 }
      )
    } else {
      setTimeout(任務, 1500)
    }
  }

  /**
   * 空閒時預加載指標包的 WASM（278 KB / gzip 119 KB）。
   * 首次重算/靜態重碼要等這份二進制下載完才能算；提前在空閒時取好，
   * 用户點「重新計算」時就不必再等網絡。失敗不影響任何功能——
   * 真正的計算入口仍會再次呼叫 getWasmModule() 並抛出可見錯誤。
   */
  static async 預加載WASM(): Promise<void> {
    try {
      await getWasmModule()
      調試日誌('✅ 指標包 WASM 已預加載')
    } catch (error) {
      console.warn('⚠️ 指標包 WASM 預加載失敗（不影響功能）:', error)
    }
  }

  /**
   * 整句頁預加載：全部字頻 + 預取模型與 delta 表。
   * 模型與 delta 由 Worker 自己 fetch，主線程只放 <link rel="prefetch"> 暖 HTTP 緩存。
   */
  static async 預加載整句資源(): Promise<void> {
    try {
      await Promise.all([
        字頻表服務類别.加載北語簡體字頻(),
        字頻表服務類别.加載臺標繁體字頻(),
        字頻表服務類别.加載知乎簡體字頻(),
        字頻表服務類别.加載古籍繁體字頻(),
        字頻表服務類别.計算繁簡聯合字頻(),
      ])
      調試日誌('✅ 整句字頻已預加載')
    } catch (error) {
      console.warn('⚠️ 整句字頻預加載失敗（不影響功能）:', error)
    }

    if (typeof document === 'undefined') return
    for (const 文件 of ['/data/sentence-ngram-small.hng', '/data/sentence-4gram-delta.bin']) {
      const 地址 = 公開路徑(文件)
      if (document.querySelector(`link[rel="prefetch"][href="${地址}"]`)) continue
      const 鏈接 = document.createElement('link')
      鏈接.rel = 'prefetch'
      鏈接.as = 'fetch'
      鏈接.href = 地址
      document.head.appendChild(鏈接)
    }
  }
}
