/**
 * 速度與鍵位頁
 *
 * 速度當量與鍵位熱力共用同一份按鍵/鍵頻語境，合到一頁的兩個 Tab；
 * 舊路由 /heatmap 由 App.tsx 重定向到 ?tab=heatmap。
 */
import { Tabs } from 'antd'
import { useSearchParams } from 'react-router-dom'
import KeyboardHeatmapPage from './KeyboardHeatmapPage'
import SpeedEquivalentPage from './SpeedEquivalentPage'

export default function SpeedAndHeatmapPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const 當前Tab = searchParams.get('tab') === 'heatmap' ? 'heatmap' : 'speed'

  return (
    <div style={{ padding: 24 }}>
      <Tabs
        activeKey={當前Tab}
        onChange={鍵 =>
          setSearchParams(鍵 === 'heatmap' ? { tab: 'heatmap' } : {}, { replace: true })
        }
        items={[
          { key: 'speed', label: '速度當量', children: <SpeedEquivalentPage /> },
          { key: 'heatmap', label: '鍵位熱力', children: <KeyboardHeatmapPage /> },
        ]}
      />
    </div>
  )
}
