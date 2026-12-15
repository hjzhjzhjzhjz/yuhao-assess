/**
 * 分析頁
 *
 * 重碼分析（靜態重碼 / 動態選重）與速度與效率（速度當量 / 鍵位熱力 / 簡碼效率 / 字根手感）
 * 都只依賴碼表與字頻，合到一頁的六個 Tab；切換 Tab 同步到 URL 的 ?tab=。
 * 舊路由 /duplicate、/static、/dynamic、/speed、/heatmap、/efficiency 由 App.tsx 重定向到這裏。
 */
import { Card, Tabs } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { 字根手感面板 } from '@/components/FingeringDiagnosisPanel'
import DynamicDuplicateAnalysisPage from './DynamicDuplicateAnalysisPage'
import KeyboardHeatmapPage from './KeyboardHeatmapPage'
import ShortCodeEfficiencyPage from './ShortCodeEfficiencyPage'
import SpeedEquivalentPage from './SpeedEquivalentPage'
import StaticDuplicateAnalysisPage from './StaticDuplicateAnalysisPage'

const TAB_KEYS = ['static', 'dynamic', 'speed', 'heatmap', 'efficiency', 'fingering'] as const
type TabKey = (typeof TAB_KEYS)[number]

export default function AnalysisPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab')
  const 當前Tab: TabKey = TAB_KEYS.includes(tab as TabKey) ? (tab as TabKey) : 'static'

  return (
    <div style={{ padding: 24 }}>
      <Tabs
        activeKey={當前Tab}
        onChange={鍵 => setSearchParams(鍵 === 'static' ? {} : { tab: 鍵 }, { replace: true })}
        items={[
          { key: 'static', label: '靜態重碼', children: <StaticDuplicateAnalysisPage /> },
          { key: 'dynamic', label: '動態選重', children: <DynamicDuplicateAnalysisPage /> },
          { key: 'speed', label: '速度當量', children: <SpeedEquivalentPage /> },
          { key: 'heatmap', label: '鍵位熱力', children: <KeyboardHeatmapPage /> },
          { key: 'efficiency', label: '簡碼效率', children: <ShortCodeEfficiencyPage /> },
          {
            key: 'fingering',
            label: '字根手感',
            children: (
              <Card size="small">
                <字根手感面板 />
              </Card>
            ),
          },
        ]}
      />
    </div>
  )
}
