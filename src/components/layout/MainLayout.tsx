import { MenuOutlined } from '@ant-design/icons'
import { Layout, Spin } from 'antd'
import { type Atom, useAtomValue, useStore } from 'jotai'
import { Suspense, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import styled from 'styled-components'
import { 測評結果原子表 } from '@/atoms/analysisResults'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import { 當前方案原子狀態, 頂欄方案載入名原子狀態 } from '@/atoms/scheme'
import { useLocalSchemeSyncMetrics } from '@/hooks/useLocalSchemeSyncMetrics'
import { 取内置碼表路徑 } from '@/services/bundledCodeTableService'
import { 預取碼表 } from '@/services/codeTableDownloadService'
import { 恢復上次碼表 } from '@/services/codeTableRestoreService'
import { 數據預加載服務類别 } from '@/services/dataPreloadService'
import { 原地重算所有分析 } from '@/services/inPlaceRecomputeService'
import { 懶加載頁面 } from '@/utils/lazyWithReload'
import { AppHeader } from './AppHeader'
import type { SidebarProps } from './Sidebar'

// 側欄抽屜（Drawer + Menu）首次點開時才下載，不進首屏 JS
const 懶加載側欄 = 懶加載頁面<SidebarProps>(() =>
  import('./Sidebar').then(模塊 => ({ default: 模塊.Sidebar }))
)

const { Header, Content, Footer } = Layout

const StyledLayout = styled(Layout)`
  min-height: 100vh;
`

const StyledHeader = styled(Header)`
  background: #1c2b2d;
  color: white;
  padding: 0 24px;
  display: flex;
  align-items: center;
  height: 56px;
  line-height: 56px;

  @media (max-width: 768px) {
    padding: 6px 12px;
    height: auto;
    min-height: 56px;
    line-height: normal;
  }
`

/* 頂欄左側的導航觸發按鈕，點一下喚出左側導航抽屜 */
const NavTrigger = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  margin-right: 12px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.2s;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;

  &:hover {
    background: rgba(255, 255, 255, 0.25);
  }
`

/* 包住顶栏原有内容，避免其 width:100% 与导航按钮相加溢出 */
const HeaderContent = styled.div`
  flex: 1;
  min-width: 0;
`

/* 内容區之前是 `overflow: auto`：它自己就建立了一個 scrollport，於是裏面的
   position: sticky（整句頁吸頂工具列）全都相對它定位，而縱向滚動其實發生在
   window 上——sticky 看起來完全失效。改成 visible，不建立滚動容器。
   橫向溢出由 global.css 的 `html { overflow-x: hidden }` 兜住。 */
const StyledContent = styled(Content)`
  padding: 24px;
  background: #f5f2ea;
  overflow: visible;

  @media (max-width: 768px) {
    padding: 12px;
  }
`

/* 對比頁表格列多，放寬容器減少大屏留白；其餘頁面維持 1400px */
const ContentInner = styled.div<{ $wide?: boolean }>`
  max-width: ${p => (p.$wide ? '1800px' : '1400px')};
  margin: 0 auto;
  background: #fffdf8;
  padding: 24px;
  border-radius: 8px;
  box-shadow: 0 2px 10px rgba(28, 43, 45, 0.08);

  @media (max-width: 768px) {
    padding: 12px;
    border-radius: 6px;
  }
`

/* 懶加載分析頁時的内容區佔位，尺寸與内容區一致避免布局跳動 */
const PageLoading = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 320px;
`

const StyledFooter = styled(Footer)`
  text-align: center;
  background: #f5f2ea;
  /* 原 rgba(0,0,0,0.45) 在米色底上約 4.4:1，換成實色確保過 AA */
  color: #4c5d5a;
`

const MainColumn = styled(Layout)`
  position: relative;
`

/* 蓋住頂欄以下的主欄，側欄和頂欄留在外面。
   内層用 sticky 把轉圈釘在當前視口正中，長頁面滚下去也能看見。 */
const SchemeLoadingMask = styled.div`
  position: absolute;
  z-index: 20;
  top: 56px;
  right: 0;
  bottom: 0;
  left: 0;
  background: rgba(255, 255, 255, 0.72);
`

const SchemeLoadingContent = styled.div`
  position: sticky;
  top: 56px;
  height: calc(100vh - 56px);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  color: rgba(0, 0, 0, 0.65);
`

function MainLayout() {
  useLocalSchemeSyncMetrics()
  const store = useStore()
  const 位置 = useLocation()
  const 是對比頁 = 位置.pathname === '/comparison'
  const 碼表 = useAtomValue(碼表原子狀態)
  const 當前方案 = useAtomValue(當前方案原子狀態)
  const 頂欄方案載入名 = useAtomValue(頂欄方案載入名原子狀態)
  const [導航打開, 設置導航打開] = useState(false)
  const [側欄已掛載, 設置側欄已掛載] = useState(false)
  const 已調度補算 = useRef<unknown>(null)
  const 已嘗試恢復碼表 = useRef(false)
  const 已按路由預載 = useRef<string | null>(null)

  /* 按路由預加載：首頁什麽都不預載；分析頁空閒時預取 WASM；整句頁預載字頻與模型 */
  useEffect(() => {
    const 路徑鍵 = 位置.pathname + 位置.search
    if (已按路由預載.current === 路徑鍵) return
    已按路由預載.current = 路徑鍵
    數據預加載服務類别.按路由預加載(路徑鍵)
  }, [位置.pathname, 位置.search])

  /* 進站時把上次用過的碼表撈回來：刷新、重開標籤都不用重新上傳（抓取要幾十分鐘）。
     不擋頁面渲染——解析在背景跑，期間各頁顯示自己的「碼表處理」提示；
     若用户搶先手動上傳，恢復服務在寫回前會再檢查一次，不會覆蓋。

     要等方案到位再恢復：`當前方案` 是 atomWithStorage，jotai v2 默認 getOnInit=false，
     首屏那一拍還是 initialValue（null），此時恢復會因爲「不知道用哪個方案的參數解析」而放棄。 */
  useEffect(() => {
    if (已嘗試恢復碼表.current || !當前方案) return
    已嘗試恢復碼表.current = true
    void 恢復上次碼表(store)
  }, [當前方案, store])

  /* 碼表下載 optimisation：默認不聯網預取（慢源可能要幾分鐘），
     優先本機緩存與本地文件；只有用户显式開啓自動抓取才在空閒時預取。 */
  const 已調度預取 = useRef<string | null>(null)
  useEffect(() => {
    const url = 當前方案?.元數據.碼表下載鏈接
    if (!url || 已調度預取.current === url) return
    /* 内置碼表已隨站點部署，無需在進站時預取外鏈 */
    if (取内置碼表路徑(當前方案?.元數據.標識符, 當前方案?.元數據.碼表下載鏈接)) return
    try {
      if (localStorage.getItem('yuhao-assess-auto-fetch') !== '1') return
    } catch {
      /* 隱私模式讀不到就按默認關 */
    }
    const 執行 = () => {
      已調度預取.current = url
      void 預取碼表(url)
    }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(執行, { timeout: 4000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = setTimeout(執行, 1500)
    return () => clearTimeout(id)
  }, [當前方案?.元數據.碼表下載鏈接, 當前方案?.元數據.標識符, 當前方案])

  // 自動補齊：若有碼表但五類分析結果全缺（導入無結果方案、舊數據等），
  // 延遲一小段時間後原地重算一次。延遲是爲讓碼表解析彈窗自身的重算先完成，
  // 避免重複計算——檢查時只要任一結果非空就跳過。
  useEffect(() => {
    if (!碼表 || 已調度補算.current === 碼表) return
    const 定時器 = window.setTimeout(() => {
      if (已調度補算.current === 碼表) return
      const 結果完備 = Object.values(測評結果原子表).some(
        原子 => store.get(原子 as Atom<unknown>) !== null
      )
      if (結果完備) return
      已調度補算.current = 碼表
      void 原地重算所有分析(store)
    }, 1200)
    return () => window.clearTimeout(定時器)
  }, [碼表, store])

  const 打開導航 = () => {
    設置側欄已掛載(true)
    設置導航打開(true)
  }

  return (
    <StyledLayout>
      <MainColumn>
        <StyledHeader>
          <NavTrigger onClick={打開導航} aria-label="打開導航選單" aria-expanded={導航打開}>
            <MenuOutlined />
          </NavTrigger>
          <HeaderContent>
            <AppHeader />
          </HeaderContent>
        </StyledHeader>
        <StyledContent>
          <ContentInner $wide={是對比頁}>
            <Suspense
              fallback={
                <PageLoading>
                  <Spin size="large" />
                </PageLoading>
              }
            >
              <Outlet />
            </Suspense>
          </ContentInner>
        </StyledContent>
        <StyledFooter>宇浩漢字輸入法測評系統 © {new Date().getFullYear()}</StyledFooter>
        {頂欄方案載入名 && (
          <SchemeLoadingMask>
            <SchemeLoadingContent>
              <Spin size="large" />
              <div>正在載入方案「{頂欄方案載入名}」</div>
            </SchemeLoadingContent>
          </SchemeLoadingMask>
        )}
      </MainColumn>
      {側欄已掛載 && (
        <Suspense fallback={null}>
          <懶加載側欄 open={導航打開} onClose={() => 設置導航打開(false)} />
        </Suspense>
      )}
    </StyledLayout>
  )
}

export default MainLayout
