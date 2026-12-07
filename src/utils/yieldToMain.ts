/**
 * 讓出主線程一帧
 *
 * 長循環（整句解碼、五類分析重算）每跑幾十毫秒就交還一次控制權，
 * 滾動、點擊、進度條才不會跟着一起僵住。
 *
 * 走 `requestAnimationFrame` + 一個宏任務：確實等到瀏覽器畫完這一帧再繼續。
 * 不用 `scheduler.yield()`——它的續體優先級太高，連續讓出時别的任務（渲染、
 * 輸入、定時器）會被餓上兩百毫秒，進度條一動不動；也不用 setTimeout(0)，
 * 嵌套五層後會被節流到 4ms，幾百次讓出白白多等好幾秒。
 */

export function 讓出主線程(): Promise<void> {
  /* Worker 裏没有 rAF，也用不着等帧；走 MessageChannel 這種普通宏任務，
     既讓 worker 有機會收中止消息，又不會被 setTimeout 的 4ms 嵌套節流拖慢。
     後台標籤同理：没人看畫面，硬等 rAF 只會把測評拖慢幾倍。 */
  if (typeof document === 'undefined' || document.visibilityState === 'hidden') {
    return 讓出任務()
  }
  return new Promise(解決 => {
    let 已解決 = false
    const 結束 = () => {
      if (已解決) return
      已解決 = true
      解決()
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(結束, 0))
    } else {
      setTimeout(結束, 0)
    }
    // 兜底：少數情况下 rAF 被瀏覽器卡住，別讓測評徹底停住
    setTimeout(結束, 120)
  })
}

let 通道: MessageChannel | null = null
const 排隊: Array<() => void> = []

/** 普通宏任務讓出（不等帧）：後台或無 rAF 環境用 */
function 讓出任務(): Promise<void> {
  if (typeof MessageChannel === 'undefined') {
    return new Promise(解決 => {
      setTimeout(解決, 0)
    })
  }
  if (!通道) {
    通道 = new MessageChannel()
    通道.port1.onmessage = () => {
      排隊.shift()?.()
    }
  }
  const 當前通道 = 通道
  return new Promise(解決 => {
    排隊.push(解決)
    當前通道.port2.postMessage(null)
  })
}
