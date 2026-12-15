import { type ComponentType, lazy } from 'react'

/** 刷新標記的鍵：記住本次會話已經爲加載失敗刷新過一次，避免死循環 */
const 刷新標記鍵 = 'yuhao-assess:chunk-刷新'

/**
 * 單次 chunk 加載的超時：CDN 或代理偶爾會把請求挂住（既不返回也不報錯），
 * 沒有超時的話 Suspense 會一直停在轉圈，用户只能手動刷新。
 */
const 加載超時毫秒 = 20_000

function 已刷新過(): boolean {
  try {
    return sessionStorage.getItem(刷新標記鍵) !== null
  } catch {
    // 隱私模式等 storage 不可用的情況：當成已刷新，不自動重載，寧可落到錯誤邊界的「重新載入」按鈕
    return true
  }
}

function 記下刷新(): void {
  try {
    sessionStorage.setItem(刷新標記鍵, '1')
  } catch {
    // 同理，寫不進去就放弃自動刷新
  }
}

function 清除刷新標記(): void {
  try {
    sessionStorage.removeItem(刷新標記鍵)
  } catch {
    // 忽略
  }
}

/**
 * 在當前 URL 上加一個時間戳查詢參數，强制瀏覽器繞開 index.html 的 HTTP 缓存。
 *
 * GitHub Pages 給 index.html 發 `Cache-Control: max-age=600`；部署新版本後舊頁面
 * reload 可能仍拿到本地缓存的舊 index.html，它引用的舊 chunk 已被替换成 404，
 * 於是刷新了也還是失敗。加 `_v=` 的 URL 不在缓存鍵裏，會直接拿到新 index.html。
 */
export function 建立刷新URL(原地址: string, 時間戳: number): string {
  const url = new URL(原地址)
  url.searchParams.set('_v', String(時間戳))
  return url.toString()
}

/** 强制绕过缓存重新載入當前頁面（保留路徑、查詢參數與 hash） */
export function 刷新頁面資源(): void {
  try {
    window.location.replace(建立刷新URL(window.location.href, Date.now()))
  } catch {
    window.location.reload()
  }
}

/** 給加載器套一個超時，避免 Suspense 因請求挂住而永遠轉圈 */
export function 限時加載<T>(加載器: () => Promise<T>, 超時毫秒 = 加載超時毫秒): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const 定時器 = setTimeout(() => {
      reject(new Error('Loading chunk timed out'))
    }, 超時毫秒)
    加載器().then(
      模塊 => {
        clearTimeout(定時器)
        resolve(模塊)
      },
      錯誤 => {
        clearTimeout(定時器)
        reject(錯誤)
      }
    )
  })
}

/**
 * 路由頁面按需加載，並在 chunk 加載失敗或超時時自動刷新一次。
 *
 * 爲什麼需要這一層：部署新版本後，仍開着的舊頁面手裏的還是舊 index.html，
 * 點導航時要下載的 chunk 已被新構建换成了别的内容哈希（`chunk-xxxxxxxx.js`），
 * 請求 404，整個應用直接落進錯誤邊界，用户只看到「頁面載入失敗」。
 *
 * 流程：
 * 1. 加載 chunk（最多等 20 秒）；
 * 2. 失敗且本次會話没刷新過 → 記下標記、繞缓存刷新一次；
 * 3. 無論如何都把錯誤抛給錯誤邊界（带「重新載入」按鈕），不再用永不 resolve
 *    的 Promise 挂住 Suspense——瀏覽器若没按預期刷新（缓存命中、被攔截等），
 *    用户至少能看到可操作的提示，而不是一直轉圈。
 */
export const 懶加載頁面 = <P>(加載器: () => Promise<{ default: ComponentType<P> }>) =>
  lazy(async (): Promise<{ default: ComponentType<P> }> => {
    try {
      const 模塊 = await 限時加載(加載器)
      清除刷新標記()
      return 模塊
    } catch (錯誤) {
      if (!已刷新過()) {
        記下刷新()
        刷新頁面資源()
      } else {
        清除刷新標記()
      }
      const 原始信息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
      if (錯誤 instanceof Error) throw 錯誤
      throw new Error(`Failed to fetch dynamically imported module: ${原始信息}`, { cause: 錯誤 })
    }
  })
