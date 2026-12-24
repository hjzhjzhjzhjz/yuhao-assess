/**
 * 分析頁
 *
 * 重碼分析（靜態重碼 / 動態選重）、速度與效率（速度當量 / 鍵位熱力 / 簡碼效率 / 字根手感）
 * 與分層總覽、整句測評（較重，單獨懶加載）合到一頁；切換 Tab 同步到 URL 的 ?tab=。
 * 舊路由 /duplicate、/static、/dynamic、/speed、/heatmap、/efficiency、/sentence
 * 由 App.tsx 重定向到這裏。
 */
import { Card, Spin, Tabs } from 'antd'
import { Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FingeringDiagnosisPanel } from '@/components/FingeringDiagnosisPanel'
import { 懶加載頁面 } from '@/utils/lazyWithReload'
import DynamicDuplicateAnalysisPage from './DynamicDuplicateAnalysisPage'
import KeyboardHeatmapPage from './KeyboardHeatmapPage'
import ShortCodeEfficiencyPage from './ShortCodeEfficiencyPage'
import SpeedEquivalentPage from './SpeedEquivalentPage'
import StaticDuplicateAnalysisPage from './StaticDuplicateAnalysisPage'

// 整句測評帶 Worker 與句庫引擎，體積大，切到該 Tab 才下載
const SentenceEvaluationPage = 懶加載頁面(() => import('./SentenceEvaluationPage'))
const MetricTablePage = 懶加載頁面(() => import('./MetricTablePage'))

const TAB_KEYS = [
  'static',
  'dynamic',
  'speed',
  'heatmap',
  'efficiency',
  'fingering',
  'metrics',
  'sentence',
] as const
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
                <FingeringDiagnosisPanel />
              </Card>
            ),
          },
          {
            key: 'metrics',
            label: '分層總覽',
            children: (
              <Suspense
                fallback={
                  <div style={{ textAlign: 'center', padding: '48px 0' }}>
                    <Spin size="large" />
                  </div>
                }
              >
                <MetricTablePage />
              </Suspense>
            ),
          },
          {
            key: 'sentence',
            label: '整句測評',
            children: (
              <Suspense
                fallback={
                  <div style={{ textAlign: 'center', padding: '48px 0' }}>
                    <Spin size="large" />
                  </div>
                }
              >
                <SentenceEvaluationPage />
              </Suspense>
            ),
          },
        ]}
      />
    </div>
  )
}
