import { Navigate, useRoutes } from 'react-router-dom'
import MainLayout from './components/layout/MainLayout'
import { ThemeProvider } from './components/ThemeProvider'
import HomePage from './pages/HomePage'
import { 懶加載頁面 } from './utils/lazyWithReload'

// 分析頁按路由懶加載：首屏只下載框架與首頁，其餘頁面進入時才下載，降低初始 JS 體積
// 用 懶加載頁面 包一層：版本更新後舊 chunk 404 時自動刷新，而不是直接落到錯誤邊界
const DuplicateAnalysisPage = 懶加載頁面(() => import('./pages/DuplicateAnalysisPage'))
const SpeedAndHeatmapPage = 懶加載頁面(() => import('./pages/SpeedAndHeatmapPage'))
const ShortCodeEfficiencyPage = 懶加載頁面(() => import('./pages/ShortCodeEfficiencyPage'))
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
        path: '/duplicate',
        element: <DuplicateAnalysisPage />,
      },
      // 舊路由兼容：靜態重碼 / 動態選重合併後跳轉
      {
        path: '/static',
        element: <Navigate to="/duplicate" replace />,
      },
      {
        path: '/dynamic',
        element: <Navigate to="/duplicate?tab=dynamic" replace />,
      },
      {
        path: '/speed',
        element: <SpeedAndHeatmapPage />,
      },
      {
        path: '/efficiency',
        element: <ShortCodeEfficiencyPage />,
      },
      // 鍵位熱力合併進速度頁的 Tab
      {
        path: '/heatmap',
        element: <Navigate to="/speed?tab=heatmap" replace />,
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
export type 分析頁面路徑型别 = '/duplicate' | '/speed' | '/efficiency' | '/sentence'

function App() {
  const element = useRoutes(routes)

  // 數據預加載改由 MainLayout 按路由觸發：首頁不再預載字頻/字符集/WASM
  return <ThemeProvider>{element}</ThemeProvider>
}

export default App
