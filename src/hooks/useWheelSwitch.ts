import { useCallback, useRef } from 'react'

/** 每切換一檔所需的累積滚輪距離（像素） */
const 切換閾值 = 40
/** 兩次切換之間的最小間隔，避免觸控板一次滑動連跳好幾檔（毫秒） */
const 切換冷卻毫秒 = 180
/** 停止滚動超過這個時間，累積距離歸零（毫秒） */
const 空閒重置毫秒 = 240

/**
 * 讓一組標籤 / 菜單支持鼠標滚輪切換。
 *
 * 把返回的回調 ref 掛在容器上即可：
 * - 向下滚 → 下一個，向上滚 → 上一個
 * - 已經到頭 / 到尾：不攔截事件，頁面照常滚動
 * - 觸控板橫向滑動（|deltaX| ≥ |deltaY|）不處理，交給控件自身
 * - 累積到閾值且過了冷卻才切一檔：鼠標滚輪一格即切，觸控板小幅滑動不會誤觸
 *
 * 用回調 ref 而非 useEffect 綁定，是因爲 Drawer / Modal 這類容器關閉時
 * 内容不掛載：effect 依賴穩定、不會重跑，只有元素真正出現時才能綁上監聽。
 */
export function useWheelSwitch<T>({
  選項,
  當前值,
  設置值,
}: {
  選項: readonly T[]
  當前值: T
  設置值: (value: T) => void
}) {
  // 選項、當前值、設置值都放 ref：容器只在掛載/卸載時綁定一次，
  // 之後的變化通過 ref 讀取，避免反復重綁監聽
  const 選項引用 = useRef(選項)
  選項引用.current = 選項
  const 當前索引引用 = useRef(選項.indexOf(當前值))
  當前索引引用.current = 選項.indexOf(當前值)
  const 設置值引用 = useRef(設置值)
  設置值引用.current = 設置值

  const 累積距離 = useRef(0)
  const 上次方向 = useRef(0)
  const 上次切換時間 = useRef(0)
  const 上次事件時間 = useRef(0)

  const 處理滚輪 = useCallback((事件: WheelEvent) => {
    const 選項列表 = 選項引用.current
    const 索引 = 當前索引引用.current
    if (索引 < 0 || 選項列表.length < 2) return
    // 橫向滑動交給控件自身，不當作切換
    if (Math.abs(事件.deltaY) <= Math.abs(事件.deltaX)) return

    const 方向 = 事件.deltaY > 0 ? 1 : -1
    const 目標索引 = 索引 + 方向
    // 已經在兩端：不攔截，讓頁面正常滚動
    if (目標索引 < 0 || 目標索引 >= 選項列表.length) return

    事件.preventDefault()

    const 現在 = performance.now()
    if (現在 - 上次事件時間.current > 空閒重置毫秒 || 方向 !== 上次方向.current) {
      累積距離.current = 0
    }
    上次事件時間.current = 現在
    上次方向.current = 方向
    累積距離.current += Math.abs(事件.deltaY)

    if (累積距離.current < 切換閾值) return
    累積距離.current = 0
    if (現在 - 上次切換時間.current < 切換冷卻毫秒) return
    const 目標 = 選項列表[目標索引]
    if (目標 === undefined) return
    上次切換時間.current = 現在
    設置值引用.current(目標)
  }, [])

  // 回調 ref：元素掛載時綁定，卸載時解綁（React 19 也支持在回調裏返回清理函數，
  // 這裏仍用 ref 記録當前節點，兼容性更穩）
  const 已綁定節點 = useRef<HTMLDivElement | null>(null)
  return useCallback(
    (節點: HTMLDivElement | null) => {
      if (已綁定節點.current) {
        已綁定節點.current.removeEventListener('wheel', 處理滚輪)
      }
      已綁定節點.current = 節點
      if (節點) {
        節點.addEventListener('wheel', 處理滚輪, { passive: false })
      }
    },
    [處理滚輪]
  )
}
