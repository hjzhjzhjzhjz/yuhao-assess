import type { RefObject } from 'react'
import { useEffect, useState } from 'react'

/**
 * 判斷 sticky 元素是否已經吸在頂上。
 *
 * 用途：吸附時才加陰影或邊線，靜止時保持平面。滚動容器可能是 window，
 * 也可能是某個 `overflow: auto` 的祖先（本頁是 MainLayout 的 Content），
 * 所以監聽用捕獲階段，兩種都收得到。每幀最多算一次 rect，值不變時
 * setState 會被 React 直接跳過，不會引起多餘重繪。
 */
export function useIsStuck(ref: RefObject<HTMLElement | null>): boolean {
  const [吸頂, 設置吸頂] = useState(false)

  useEffect(() => {
    const 節點 = ref.current
    if (!節點) return

    let 幀 = 0
    const 檢查 = () => {
      幀 = 0
      設置吸頂(節點.getBoundingClientRect().top <= 0.5)
    }
    const 安排 = () => {
      if (!幀) 幀 = requestAnimationFrame(檢查)
    }

    window.addEventListener('scroll', 安排, { passive: true, capture: true })
    window.addEventListener('resize', 安排)
    檢查()

    return () => {
      window.removeEventListener('scroll', 安排, true)
      window.removeEventListener('resize', 安排)
      if (幀) cancelAnimationFrame(幀)
    }
  }, [ref])

  return 吸頂
}
