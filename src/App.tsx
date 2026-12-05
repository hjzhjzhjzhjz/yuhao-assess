import { useEffect } from 'react'
import { Navigate, useRoutes } from 'react-router-dom'
import MainLayout from './components/layout/MainLayout'
import { ThemeProvider } from './components/ThemeProvider'
import HomePage from './pages/HomePage'
import { 數據預加載服務類别 } from './services/dataPreloadService'
import { 懶加載頁面 } from './utils/lazyWithReload'

// 分析頁按路由懶加載：首屏只下載框架與首頁，其餘頁面進入時才下載，降低初始 JS 體積
// 用 懶加載頁面 包一層：版本更新後舊 chunk 404 時自動刷新，而不是直接落到錯誤邊界
const StaticDuplicateAnalysisPage = 懶加載頁面(() => import('./pages/StaticDuplicateAnalysisPage'))
const DynamicDuplicateAnalysisPage = 懶加載頁面(
  () => import('./pages/DynamicDuplicateAnalysisPage')
)
const SpeedEquivalentPage = 懶加載頁面(() => import('./pages/SpeedEquivalentPage'))
const ShortCodeEfficiencyPage = 懶加載頁面(() => import('./pages/ShortCodeEfficiencyPage'))
const KeyboardHeatmapPage = 懶加載頁面(() => import('./pages/KeyboardHeatmapPage'))
const ComparisonPage = 懶加載頁面(() => import('./pages/ComparisonPage'))
const SentenceEvaluationPage = 懶加載頁面(() => import('./pages/SentenceEvaluationPage'))

const routes = [
  {
    path: '/',
    element: <MainLayout />,
    children: [
      {
        index: true,
        element: <HomePage />,
      },
      {
        path: '/static',
        element: <StaticDuplicateAnalysisPage />,
      },
      {
        path: '/dynamic',
        element: <DynamicDuplicateAnalysisPage />,
      },
      {
        path: '/speed',
        element: <SpeedEquivalentPage />,
      },
      {
        path: '/efficiency',
        element: <ShortCodeEfficiencyPage />,
      },
      {
        path: '/heatmap',
        element: <KeyboardHeatmapPage />,
      },
      {
        path: '/sentence',
        element: <SentenceEvaluationPage />,
      },
      {
        path: '/comparison',
        element: <ComparisonPage />,
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]

// 定義所有分析頁面路徑，用於編譯時檢查
// TypeScript 7 下只保留型别别名，不再生成没有執行期用途的常量陣列
export type 分析頁面路徑型别 =
  | '/dynamic'
  | '/static'
  | '/speed'
  | '/efficiency'
  | '/heatmap'
  | '/sentence'

function App() {
  const element = useRoutes(routes)

  // 應用啓動時預加載數據
  useEffect(() => {
    數據預加載服務類别.啓動預加載()
  }, [])

  return <ThemeProvider>{element}</ThemeProvider>
}

export default App
