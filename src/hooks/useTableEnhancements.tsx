/**
 * 表格增強 Hook（移植自 chai-system-dev 的 多重排序.tsx 與 列寬可調.tsx）
 *
 * 提供兩項纯前端交互能力，不依賴任何業務數據：
 *  - 用多重排序：每列三態循環（默認方向 → 反方向 → 取消），最後點擊的列優先級最高，
 *    逐列比較排序；排序狀態持久化到 localStorage，各表互不干擾。
 *  - 用可調列寬：表頭右緣拖動改寬度，鬆手後持久化，下次打開仍是這個寬度。
 *    寬度爲 0 表示「跟着單元格走」，不固定寬度。
 *
 * 與 chai 原版的差異：原版排序狀態存在統一的用户设置文件（OPFS），
 * 這裏改用 localStorage（yuhao 既有持久化方式），其餘交互邏輯一致。
 */

import { Tooltip } from 'antd'
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'

/** 排序方向。 */
export type 排序方向 = 'ascend' | 'descend'

/** 一個排序項：某列按某方向排。 */
export interface 排序項 {
  列: string
  方向: 排序方向
}

/** 讀取持久化排序；損壞時返回 null 走默認值。 */
function 讀排序(鍵: string): 排序項[] | null {
  try {
    const 原始 = localStorage.getItem(鍵)
    if (!原始) return null
    const 值 = JSON.parse(原始) as unknown
    if (!Array.isArray(值)) return null
    return 值.filter(
      (項): 項 is 排序項 =>
        typeof 項 === 'object' &&
        項 !== null &&
        typeof (項 as 排序項).列 === 'string' &&
        ((項 as 排序項).方向 === 'ascend' || (項 as 排序項).方向 === 'descend')
    )
  } catch {
    return null
  }
}

/** 寫入持久化排序。 */
function 寫排序(鍵: string, 值: 排序項[]): void {
  try {
    localStorage.setItem(鍵, JSON.stringify(值))
  } catch {
    /* 私密模式或配額耗盡時靜默降級，不影響排序本身 */
  }
}

/** 排序三角與優先級數字的統一顔色（與 antd 主色一致）。 */
const 排序藍 = '#1677ff'

/** 渲染可排序列的表頭：虚線標題 + 上下三角 + 優先級數字。 */
function 排序列頭(
  排序: 排序項[],
  點排序: (列: string) => void,
  列: string,
  文字: string,
  説明: string
): ReactNode {
  const 級 = 排序.findIndex(項 => 項.列 === 列)
  const 項 = 級 >= 0 ? 排序[級] : undefined
  const 三角 = (朝上: boolean, 亮: boolean) => (
    <span
      style={{
        display: 'block',
        width: 0,
        height: 0,
        borderLeft: '4px solid transparent',
        borderRight: '4px solid transparent',
        ...(朝上
          ? { borderBottom: `5px solid ${亮 ? 排序藍 : '#d9d9d9'}` }
          : { borderTop: `5px solid ${亮 ? 排序藍 : '#d9d9d9'}` }),
      }}
    />
  )
  return (
    <Tooltip title={説明}>
      <button
        type="button"
        onClick={() => 點排序(列)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 3,
          border: 0,
          background: 'none',
          padding: 0,
          margin: 0,
          font: 'inherit',
          color: 'inherit',
          cursor: 'pointer',
        }}
      >
        <span style={{ borderBottom: '1px dashed rgba(0, 0, 0, 0.35)' }}>{文字}</span>
        <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 1 }}>
          {三角(true, 項?.方向 === 'ascend')}
          {三角(false, 項?.方向 === 'descend')}
        </span>
        {項 && (
          <span style={{ color: 排序藍, fontSize: 10, lineHeight: 1, fontWeight: 600 }}>
            {級 + 1}
          </span>
        )}
      </button>
    </Tooltip>
  )
}

/**
 * 用多重排序：傳入表標識、默認排序、原始行與取值函數，返回表頭與排好序的行。
 * 函數名用 use 前綴以便 biome 的 hooks 規則識别，對外以繁體别名「用多重排序」導出。
 */
export function useMultiSort<T>({
  標識,
  默認,
  行們,
  取值,
  起始方向,
}: {
  標識: string
  默認: 排序項[]
  行們: T[]
  取值: (行: T, 列: string) => string | number
  起始方向?: Record<string, 排序方向>
}) {
  const 存储鍵 = `表格排序:${標識}`
  const [排序, set排序] = useState<排序項[]>(() => 讀排序(存储鍵) ?? 默認)

  const 點排序 = useCallback(
    (列: string) => {
      set排序(舊 => {
        const 原項 = 舊.find(項 => 項.列 === 列)
        const 其餘 = 舊.filter(項 => 項.列 !== 列)
        const 首 = 起始方向?.[列] ?? 默認.find(項 => 項.列 === 列)?.方向 ?? 'ascend'
        const 次: 排序方向 = 首 === 'ascend' ? 'descend' : 'ascend'
        let 下: 排序項[]
        if (!原項) 下 = [{ 列, 方向: 首 }, ...其餘]
        else if (原項.方向 === 首) 下 = [{ 列, 方向: 次 }, ...其餘]
        else 下 = 其餘
        寫排序(存储鍵, 下)
        return 下
      })
    },
    [存储鍵, 起始方向, 默認]
  )

  /** 上一列相等才看下一列；全部相等時穩定保留原始次序。 */
  const 行們排序後 = useMemo(() => {
    if (排序.length === 0) return 行們
    return [...行們].sort((甲, 乙) => {
      for (const { 列, 方向 } of 排序) {
        const 甲值 = 取值(甲, 列)
        const 乙值 = 取值(乙, 列)
        let 比 = 0
        if (typeof 甲值 === 'number' && typeof 乙值 === 'number') 比 = 甲值 - 乙值
        else 比 = String(甲值).localeCompare(String(乙值), 'zh-Hans-CN')
        if (比 !== 0) return 方向 === 'ascend' ? 比 : -比
      }
      return 0
    })
  }, [行們, 排序, 取值])

  const 表頭 = useCallback(
    (列: string, 文字: string, 説明: string) => 排序列頭(排序, 點排序, 列, 文字, 説明),
    [排序, 點排序]
  )

  return { 表頭, 行們排序後, 排序 }
}

/** 讀取持久化列寬。 */
function 讀列寬(鍵: string): Record<string, number> {
  try {
    const 原始 = localStorage.getItem(鍵)
    if (!原始) return {}
    const 值 = JSON.parse(原始) as unknown
    if (typeof 值 !== 'object' || 值 === null || Array.isArray(值)) return {}
    const 結果: Record<string, number> = {}
    for (const [列, 寬] of Object.entries(值)) {
      if (typeof 寬 === 'number' && 寬 >= 0) 結果[列] = 寬
    }
    return 結果
  } catch {
    return {}
  }
}

/**
 * 用可調列寬：表頭右緣拖動改寬度，鬆手持久化。
 * 函數名用 use 前綴以便 biome 的 hooks 規則識别，對外以繁體别名「用可調列寬」導出。
 */
export function useColumnResize(標識: string, 默認: Record<string, number>) {
  const 存储鍵 = `表格列寬:${標識}`
  const [覆蓋, set覆蓋] = useState<Record<string, number>>(() => 讀列寬(存储鍵))
  const 最新 = useRef(覆蓋)

  /** 某列寬度；0 表示不固定。 */
  const 寬 = useCallback(
    (列: string): number | undefined => {
      const 值 = 覆蓋[列] ?? 默認[列] ?? 0
      return 值 > 0 ? 值 : undefined
    },
    [覆蓋, 默認]
  )

  const 拖 = useCallback(
    (列: string, 事件: React.PointerEvent) => {
      事件.preventDefault()
      事件.stopPropagation()
      const 格 = (事件.currentTarget as HTMLElement).closest('th')
      const 起X = 事件.clientX
      const 起寬 = 格?.getBoundingClientRect().width ?? 默認[列] ?? 96
      const 移 = (移動事件: PointerEvent) => {
        const 新 = Math.max(48, Math.round(起寬 + 移動事件.clientX - 起X))
        const 下 = { ...最新.current, [列]: 新 }
        最新.current = 下
        set覆蓋(下)
      }
      const 放 = () => {
        window.removeEventListener('pointermove', 移)
        window.removeEventListener('pointerup', 放)
        try {
          localStorage.setItem(存储鍵, JSON.stringify(最新.current))
        } catch {
          /* 配額耗盡時靜默降級 */
        }
      }
      window.addEventListener('pointermove', 移)
      window.addEventListener('pointerup', 放)
    },
    [存储鍵, 默認]
  )

  /** 給表頭掛上拖動把手；點擊把手不冒泡到排序按鈕。 */
  const 可調 = useCallback(
    (列: string, 節點: ReactNode): ReactNode => (
      <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
        {節點}
        <span
          onPointerDown={事件 => 拖(列, 事件)}
          onClick={事件 => 事件.stopPropagation()}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            right: -8,
            width: 14,
            cursor: 'col-resize',
            zIndex: 3,
          }}
        />
      </span>
    ),
    [拖]
  )

  return { 寬, 可調 }
}

/** 繁體别名：保持與頁面调用側一致的命名風格。 */
export const 用多重排序 = useMultiSort
export const 用可調列寬 = useColumnResize
