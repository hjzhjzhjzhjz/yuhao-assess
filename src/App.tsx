import { Navigate, useRoutes } from 'react-router-dom'
import MainLayout from './components/layout/MainLayout'
import { ThemeProvider } from './components/ThemeProvider'
import HomePage from './pages/HomePage'
import { 懶加載頁面 } from './utils/lazyWithReload'

// 分析頁按路由懶加載：首屏只下載框架與首頁，其餘頁面進入時才下載，降低初始 JS 體積
// 用 懶加載頁面 包一層：版本更新後舊 chunk 404 時自動刷新，而不是直接落到錯誤邊界
const AnalysisPage = 懶加載頁面(() => import('./pages/AnalysisPage'))
const ComparisonPage = 懶加載頁面(() => import('./pages/ComparisonPage'))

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
        path: '/analysis',
        element: <AnalysisPage />,
      },
      // 舊路由兼容：重碼分析、速度與效率、整句測評合併後跳到 /analysis 對應 Tab
      {
        path: '/duplicate',
        element: <Navigate to="/analysis" replace />,
      },
      {
        path: '/static',
        element: <Navigate to="/analysis" replace />,
      },
      {
        path: '/dynamic',
        element: <Navigate to="/analysis?tab=dynamic" replace />,
      },
      {
        path: '/speed',
        element: <Navigate to="/analysis?tab=speed" replace />,
      },
      {
        path: '/efficiency',
        element: <Navigate to="/analysis?tab=efficiency" replace />,
      },
      {
        path: '/heatmap',
        element: <Navigate to="/analysis?tab=heatmap" replace />,
      },
      {
        path: '/metrics',
        element: <Navigate to="/analysis?tab=metrics" replace />,
      },
      {
        path: '/sentence',
        element: <Navigate to="/analysis?tab=sentence" replace />,
      },
      {
        path: '/comparison',
        element: <ComparisonPage />,
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]

function App() {
  const element = useRoutes(routes)

  // 數據預加載改由 MainLayout 按路由觸發：首頁不再預載字頻/字符集/WASM
  return <ThemeProvider>{element}</ThemeProvider>
}

export default App
