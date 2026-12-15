/**
 * 速度與效率頁
 *
 * 速度當量、鍵位熱力、簡碼效率、字根手感都只依賴碼表與字頻，
 * 合到一頁的四個 Tab；舊路由 /heatmap、/efficiency 由 App.tsx 重定向到 ?tab=...。
 */
import { Card, Tabs } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { 字根手感面板 } from '@/components/FingeringDiagnosisPanel'
import KeyboardHeatmapPage from './KeyboardHeatmapPage'
import ShortCodeEfficiencyPage from './ShortCodeEfficiencyPage'
import SpeedEquivalentPage from './SpeedEquivalentPage'

const TAB_KEYS = ['speed', 'heatmap', 'efficiency', 'fingering'] as const
type TabKey = (typeof TAB_KEYS)[number]

export default function SpeedAnalysisPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab')
  const 當前Tab: TabKey = TAB_KEYS.includes(tab as TabKey) ? (tab as TabKey) : 'speed'

  return (
    <div style={{ padding: 24 }}>
      <Tabs
        activeKey={當前Tab}
        onChange={鍵 => setSearchParams(鍵 === 'speed' ? {} : { tab: 鍵 }, { replace: true })}
        items={[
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
