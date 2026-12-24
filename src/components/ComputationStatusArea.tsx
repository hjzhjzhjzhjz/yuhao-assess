import { Alert, Spin } from 'antd'
import type { CSSProperties } from 'react'

interface ComputationStatusAreaProps {
  錯誤信息: string | null
  清除錯誤: () => void
  /** 正在計算：顯示轉圈與説明，否則不渲染 */
  計算中: boolean
  計算中文字: string
  /** 未計算且無結果時顯示的提示；不傳則不顯示 */
  無數據提示?: string
  /** 面板内嵌用較紧凑的尺寸 */
  緊湊?: boolean
  區塊樣式?: CSSProperties
}

/**
 * 各分析面板共用的「錯誤 → 加載中 → 無數據提示」狀態區。
 */
export function ComputationStatusArea({
  錯誤信息,
  清除錯誤,
  計算中,
  計算中文字,
  無數據提示,
  緊湊 = false,
  區塊樣式,
}: ComputationStatusAreaProps) {
  return (
    <>
      {錯誤信息 && (
        <Alert
          title={錯誤信息}
          type="error"
          showIcon
          closable
          onClose={清除錯誤}
          style={區塊樣式}
        />
      )}
      {計算中 && (
        <div style={{ textAlign: 'center', padding: 緊湊 ? '32px 0' : '48px 0' }}>
          <Spin size={緊湊 ? 'default' : 'large'} />
          <p style={{ marginTop: 緊湊 ? 12 : 16 }}>{計算中文字}</p>
        </div>
      )}
      {!計算中 && !錯誤信息 && 無數據提示 && (
        <Alert title={無數據提示} type="info" showIcon style={區塊樣式} />
      )}
    </>
  )
}

export default ComputationStatusArea
