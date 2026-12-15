/**
 * 重碼分析頁
 *
 * 把原本兩個路由（/static 靜態重碼、/dynamic 動態選重）合到一頁的兩個 Tab，
 * 舊路由由 App.tsx 重定向到這裏（?tab=dynamic）。切換 Tab 會同步到 URL。
 */
import { Tabs } from 'antd'
import { useSearchParams } from 'react-router-dom'
import DynamicDuplicateAnalysisPage from './DynamicDuplicateAnalysisPage'
import StaticDuplicateAnalysisPage from './StaticDuplicateAnalysisPage'

export default function DuplicateAnalysisPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const 當前Tab = searchParams.get('tab') === 'dynamic' ? 'dynamic' : 'static'

  return (
    <div style={{ padding: 24 }}>
      <Tabs
        activeKey={當前Tab}
        onChange={鍵 =>
          setSearchParams(鍵 === 'dynamic' ? { tab: 'dynamic' } : {}, { replace: true })
        }
        items={[
          { key: 'static', label: '靜態重碼', children: <StaticDuplicateAnalysisPage /> },
          { key: 'dynamic', label: '動態選重', children: <DynamicDuplicateAnalysisPage /> },
        ]}
      />
    </div>
  )
}
