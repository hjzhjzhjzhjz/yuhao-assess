/**
 * 碼表下載服務
 *
 * 瓶頸在網絡，不在解析：shurufa.app 那份 1.2 MB 的表，瀏覽器實測要 12 秒，
 * 而 zhuyuhao.com 約 2 秒。做成三層：
 *   ① 空閒預取：方案到位後就在背景抓一份進本機，用户打開解析彈窗時直接命中；
 *   ② 下载缓存：按链接存原始文本，有效期内存取零网络；提供「強制刷新」绕过；
 *   ③ 请求合併：预取与手動抓取撞在一起時共用同一個 Promise，不下載兩遍。
 *
 * 備選方案 Range 併發已放棄：兩個源要嘛不支援 Range，要嘛 Range 落在 gzip
 * 壓縮字節上（第二段解不出來），拼起來是壞數據。
 */

import { type 文本編碼, 解碼文本 } from '@/utils/decodeText'

/** 缓存有效期：7 天。碼表很少改，過期後自动重新抓一次即可 */
const 有效期毫秒 = 7 * 24 * 60 * 60 * 1000

const 庫名 = 'yuhao-assess'
const 倉名 = 'codeTableDownloads'
/** 與 codeTableStore 共用版本；兩邊升級時都把兩個倉建好 */
const 庫版本 = 2

export interface 下載緩存記録 {
  文本: string
  編碼: 文本編碼
  時間戳: number
  字節數: number
}

export interface 碼表下載結果 extends 下載緩存記録 {
  來源: 'cache' | 'network'
  /** 网络耗时（缓存命中时为 0） */
  耗時毫秒: number
}

export interface 下載選項 {
  /** 跳過缓存重新抓 */
  強制刷新?: boolean
  /** 進度回調：字節數與總量（總量可能为 0，表示服务器没给 content-length） */
  進度?: (已收: number, 總長: number) => void
  /** 中止信號 */
  信號?: AbortSignal
}

function 打開庫(): Promise<IDBDatabase | null> {
  return new Promise(解決 => {
    if (typeof indexedDB === 'undefined') {
      解決(null)
      return
    }
    try {
      const 請求 = indexedDB.open(庫名, 庫版本)
      請求.onupgradeneeded = () => {
        if (!請求.result.objectStoreNames.contains('codeTables'))
          請求.result.createObjectStore('codeTables')
        if (!請求.result.objectStoreNames.contains(倉名)) 請求.result.createObjectStore(倉名)
      }
      請求.onsuccess = () => {
        const 庫 = 請求.result
        if (庫.objectStoreNames.contains(倉名)) 解決(庫)
        else {
          庫.close()
          解決(null)
        }
      }
      請求.onerror = () => 解決(null)
      請求.onblocked = () => 解決(null)
    } catch {
      解決(null)
    }
  })
}

async function 讀記録(鍵: string): Promise<下載緩存記録 | null> {
  const 庫 = await 打開庫()
  if (!庫) return null
  return new Promise(解決 => {
    try {
      const 交易 = 庫.transaction(倉名, 'readonly')
      const 請求 = 交易.objectStore(倉名).get(鍵)
      let 結果: 下載緩存記録 | null = null
      請求.onsuccess = () => {
        結果 = (請求.result as 下載緩存記録 | undefined) ?? null
      }
      請求.onerror = () => {
        庫.close()
        解決(null)
      }
      交易.oncomplete = () => {
        庫.close()
        解決(結果)
      }
      交易.onabort = () => {
        庫.close()
        解決(null)
      }
    } catch {
      庫.close()
      解決(null)
    }
  })
}

async function 寫記録(鍵: string, 記録: 下載緩存記録): Promise<void> {
  const 庫 = await 打開庫()
  if (!庫) return
  return new Promise(解決 => {
    try {
      const 交易 = 庫.transaction(倉名, 'readwrite')
      交易.objectStore(倉名).put(記録, 鍵)
      交易.oncomplete = () => {
        庫.close()
        解決()
      }
      交易.onerror = () => {
        庫.close()
        解決()
      }
      交易.onabort = () => {
        庫.close()
        解決()
      }
    } catch {
      庫.close()
      解決()
    }
  })
}

/** 快取是否有效（未過期） */
export function 緩存有效(記録: 下載緩存記録 | null): boolean {
  return (
    !!記録 &&
    typeof 記録.文本 === 'string' &&
    記録.文本.length > 0 &&
    Date.now() - 記録.時間戳 < 有效期毫秒
  )
}

/** 只讀緩存，不發網絡請求。供 UI 判斷是否顯示「強制刷新」 */
export async function 讀取碼表下載緩存(url: string): Promise<下載緩存記録 | null> {
  const 記録 = await 讀記録(url)
  return 緩存有效(記録) ? 記録 : null
}

/** 清掉某個链接的缓存（或全部） */
export async function 清除碼表下載緩存(url?: string): Promise<void> {
  const 庫 = await 打開庫()
  if (!庫) return
  return new Promise(解決 => {
    try {
      const 交易 = 庫.transaction(倉名, 'readwrite')
      if (url) 交易.objectStore(倉名).delete(url)
      else 交易.objectStore(倉名).clear()
      交易.oncomplete = () => {
        庫.close()
        解決()
      }
      交易.onerror = () => {
        庫.close()
        解決()
      }
    } catch {
      庫.close()
      解決()
    }
  })
}

/** 同一链接的在途请求，预取与手動抓取共用 */
const 在途 = new Map<string, Promise<碼表下載結果>>()

/**
 * 下載碼表文本。缓存命中直接回，未命中走網絡並寫缓存。
 * 異常一律向上抛，由調用方决定怎麽提示。
 */
export function 下載碼表文本(url: string, 選項: 下載選項 = {}): Promise<碼表下載結果> {
  const 現有 = 在途.get(url)
  if (現有) {
    /* 预取正在下载时用户点抓取：复用同一份网络请求。
       调用方自己的超时/中止只让这一路失败，不影响另一个消费者。 */
    if (!選項.信號) return 現有
    return Promise.race([
      現有,
      new Promise<碼表下載結果>((_, 拒絶) => {
        const 中止 = () => 拒絶(new DOMException('Aborted', 'AbortError'))
        if (選項.信號?.aborted) 中止()
        else 選項.信號?.addEventListener('abort', 中止, { once: true })
      }),
    ])
  }

  const 任務 = (async (): Promise<碼表下載結果> => {
    const 開始 = performance.now()
    if (!選項.強制刷新) {
      const 記録 = await 讀記録(url)
      if (緩存有效(記録) && 記録) {
        return { ...記録, 來源: 'cache', 耗時毫秒: 0 }
      }
    }

    const 控制器 = new AbortController()
    const 中轉 = (信號?: AbortSignal) => {
      if (!信號) return
      if (信號.aborted) 控制器.abort(信號.reason)
      else 信號.addEventListener('abort', () => 控制器.abort(信號.reason), { once: true })
    }
    中轉(選項.信號)

    const response = await fetch(url, { signal: 控制器.signal })
    if (!response.ok) throw new Error(`下載失敗: ${response.status} ${response.statusText}`)

    const 總長 = Number(response.headers.get('content-length') ?? 0)
    const 塊: Uint8Array[] = []
    let 已收 = 0
    let 上次回報 = 0

    if (response.body) {
      const 讀取器 = response.body.getReader()
      for (;;) {
        const { done, value } = await 讀取器.read()
        if (done) break
        if (!value) continue
        塊.push(value)
        已收 += value.length
        const 現在 = performance.now()
        if (選項.進度 && 現在 - 上次回報 >= 100) {
          上次回報 = 現在
          選項.進度(已收, 總長)
        }
      }
    } else {
      const 全 = new Uint8Array(await response.arrayBuffer())
      塊.push(全)
      已收 = 全.length
    }
    選項.進度?.(已收, 總長)

    const 合併 = new Uint8Array(已收)
    let 位移 = 0
    for (const 一塊 of 塊) {
      合併.set(一塊, 位移)
      位移 += 一塊.length
    }
    const { 文本, 編碼 } = 解碼文本(合併.buffer)
    const 記録: 下載緩存記録 = { 文本, 編碼, 時間戳: Date.now(), 字節數: 已收 }
    void 寫記録(url, 記録)
    return { ...記録, 來源: 'network', 耗時毫秒: Math.round(performance.now() - 開始) }
  })()

  在途.set(url, 任務)
  void 任務.finally(() => {
    if (在途.get(url) === 任務) 在途.delete(url)
  })
  return 任務
}

/**
 * 空閒預取：只抓文本進缓存，不解析、不改任何原子狀態。
 * 任何失敗都静默（用户仍可手動抓取或上傳）。
 */
export async function 預取碼表(url: string | undefined): Promise<void> {
  if (!url) return
  try {
    const 記録 = await 讀記録(url)
    if (緩存有效(記録)) return
    await 下載碼表文本(url, { 信號: AbortSignal.timeout(60_000) })
  } catch {
    /* 預取是加分項：失敗不提示，不影響正常抓取 */
  }
}
