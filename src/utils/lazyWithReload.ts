import { type ComponentType, lazy } from 'react'

/** 刷新標記的鍵：記住本次會話已經爲加載失敗刷新過一次，避免死循環 */
const 刷新標記鍵 = 'yuhao-assess:chunk-刷新'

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
 * 路由頁面按需加載，並在 chunk 加載失敗時自動刷新一次。
 *
 * 爲什麼需要這一層：部署新版本後，仍開着的舊頁面手裏的還是舊 index.html，
 * 點導航時要下載的 chunk 已被新構建换成了别的内容哈希（`chunk-xxxxxxxx.js`），
 * 請求 404，整個應用直接落進錯誤邊界，用户只看到「頁面載入失敗」。
 * 這裡先自動刷新去拿新的 index.html；刷新過一次還失敗，才把錯誤交給錯誤邊界，
 * 免得網絡真斷時陷入無限刷新。
 */
export const 懶加載頁面 = (加載器: () => Promise<{ default: ComponentType }>) =>
  lazy(async () => {
    try {
      const 模塊 = await 加載器()
      清除刷新標記()
      return 模塊
    } catch (錯誤) {
      if (已刷新過()) {
        清除刷新標記()
        throw 錯誤
      }
      記下刷新()
      window.location.reload()
      // 刷新真正發生前先挂住，别讓錯誤邊界閃一下再消失
      return await new Promise<{ default: ComponentType }>(() => {
        // 永不 resolve：等瀏覽器執行 reload
      })
    }
  })
