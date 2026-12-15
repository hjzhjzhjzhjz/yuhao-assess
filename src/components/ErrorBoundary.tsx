import { Button, Result } from 'antd'
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { 刷新頁面資源 } from '@/utils/lazyWithReload'

interface 錯誤邊界属性 {
  children: ReactNode
}

interface 錯誤邊界状态 {
  錯誤: Error | null
}

/** 捕獲子樹渲染錯誤，顯示友好降級頁，避免單一分析頁出錯導致整站白屏 */
export class ErrorBoundary extends Component<錯誤邊界属性, 錯誤邊界状态> {
  state: 錯誤邊界状态 = { 錯誤: null }

  static getDerivedStateFromError(錯誤: Error): 錯誤邊界状态 {
    return { 錯誤 }
  }

  componentDidCatch(錯誤: Error, 資訊: ErrorInfo): void {
    console.error('[ErrorBoundary] 頁面渲染錯誤:', 錯誤, 資訊.componentStack)
  }

  /** 動態 import 的 chunk 拉不回來（多半是版本更新後舊文件已被删），文案要説得明白些 */
  private 是版本過期(): boolean {
    const 信息 = this.state.錯誤?.message ?? ''
    return /dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically/i.test(
      信息
    )
  }

  render(): ReactNode {
    if (this.state.錯誤) {
      const 版本過期 = this.是版本過期()
      return (
        <Result
          status="error"
          title={版本過期 ? '頁面版本已更新' : '頁面載入失敗'}
          subTitle={
            版本過期
              ? '這個頁面的資源已經隨新版本替换，重新載入即可繼續。'
              : '發生了意外錯誤，請重新載入頁面後重試。'
          }
          extra={
            <Button type="primary" onClick={() => 刷新頁面資源()}>
              重新載入
            </Button>
          }
        />
      )
    }
    return this.props.children
  }
}
