import {
  CopyOutlined,
  DeleteOutlined,
  PlusCircleOutlined,
  SettingOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { Modal, message, Spin, Typography } from 'antd'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { lazy, Suspense, useState } from 'react'
import styled from 'styled-components'
import { 原始碼表原子狀態, 碼表原子狀態, 編碼預覽數據原子狀態 } from '@/atoms/codeTable'
import { 動態選重分析原子狀態 } from '@/atoms/dynamicDuplicate'
import { 手感診斷分析原子狀態 } from '@/atoms/fingeringDiagnosis'
import { 鍵位熱力分析原子狀態 } from '@/atoms/keyboardHeatmap'
import {
  本地方案列表原子狀態,
  生成克隆後綴,
  生成本地標識符,
  當前本地方案標識符原子狀態,
} from '@/atoms/localSchemes'
import { 方案列表原子狀態, 當前方案原子狀態, 頂欄方案載入名原子狀態 } from '@/atoms/scheme'
import { 簡碼效率分析原子狀態 } from '@/atoms/shortCodeEfficiency'
import { 當量詳情原子狀態, 速度當量分析原子狀態 } from '@/atoms/speedEquivalent'
import { 靜態重碼分析原子狀態 } from '@/atoms/staticDuplicate'
import SchemeCard from '@/components/SchemeCard'
import { 應用方案數據, type 方案應用Setters, 清空所有Atom } from '@/services/atomResetService'
import { 收集測評結果 } from '@/services/exportService'
import { 創建空白方案, 加載方案, 查找方案鍵名 } from '@/services/schemeService'
import type { 方案列表項介面, 方案配置介面 } from '@/types/scheme'
import { 等界面繪製 } from '@/utils/wait-for-paint'

// 碼表解析面板與方案配置面板都只在彈窗打開時才需要：動態加載，不進首屏 JS。
// （碼表解析帶着 Table / Select / Upload / 字根表等一整組重組件）
const 懶加載碼表解析 = lazy(() => import('@/components/CodeTableParser'))
const 懶加載配置面板 = lazy(() => import('@/components/SchemeConfigPanel'))

const { Title } = Typography

/* ============================================================
   樣式
   ============================================================ */

const Page = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
`

const SectionHead = styled.div`
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 12px;
`

const SectionTitle = styled(Title)`
  && {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    color: var(--color-text-primary);
  }
`

const SchemeGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 14px;

  @media (max-width: 768px) {
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
  }
`

/* 新建方案入口卡片 */
const NewSchemeCard = styled.button`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 138px;
  padding: 16px;
  cursor: pointer;
  border: 1.5px dashed var(--color-primary);
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--color-primary);
  transition: all var(--transition-base);

  &:hover {
    background: var(--color-primary-light);
    box-shadow: var(--shadow-md);
  }

  .anticon {
    font-size: 26px;
  }

  @media (max-width: 768px) {
    min-height: 120px;
    padding: 12px;
  }
`

function HomePage() {
  const [當前方案, 設置當前方案] = useAtom(當前方案原子狀態)
  const 方案列表 = useAtomValue(方案列表原子狀態)
  const 動態選重分析結果 = useAtomValue(動態選重分析原子狀態)
  const 靜態重碼分析結果 = useAtomValue(靜態重碼分析原子狀態)
  const 速度當量分析結果 = useAtomValue(速度當量分析原子狀態)
  const 簡碼效率分析結果 = useAtomValue(簡碼效率分析原子狀態)
  const 鍵位熱力分析結果 = useAtomValue(鍵位熱力分析原子狀態)
  const 設置動態選重分析結果 = useSetAtom(動態選重分析原子狀態)
  const 設置靜態重碼分析結果 = useSetAtom(靜態重碼分析原子狀態)
  const 設置速度當量分析結果 = useSetAtom(速度當量分析原子狀態)
  const 設置簡碼效率分析結果 = useSetAtom(簡碼效率分析原子狀態)
  const 設置鍵位熱力分析結果 = useSetAtom(鍵位熱力分析原子狀態)
  const 設置手感診斷分析結果 = useSetAtom(手感診斷分析原子狀態)
  const 設置當量詳情 = useSetAtom(當量詳情原子狀態)
  const 設置碼表數據 = useSetAtom(碼表原子狀態)
  const 碼表數據 = useAtomValue(碼表原子狀態)
  const 設置原始碼表 = useSetAtom(原始碼表原子狀態)
  const 設置編碼預覽數據 = useSetAtom(編碼預覽數據原子狀態)
  const [本地方案列表, 設置本地方案列表] = useAtom(本地方案列表原子狀態)
  const [當前本地方案標識符, 設置當前本地方案標識符] = useAtom(當前本地方案標識符原子狀態)
  const [加載中, 設置加載中] = useState(false)
  const 頂欄方案載入名 = useAtomValue(頂欄方案載入名原子狀態)
  const 設置頂欄方案載入名 = useSetAtom(頂欄方案載入名原子狀態)
  const 方案載入中 = 加載中 || 頂欄方案載入名 !== null
  const [配置窗口, 設置配置窗口] = useState(false)
  const [碼表解析窗口, 設置碼表解析窗口] = useState(false)

  const 方案Setters: 方案應用Setters = {
    設置當前方案,
    設置碼表數據,
    設置原始碼表,
    設置編碼預覽數據,
    設置靜態重碼分析結果,
    設置動態選重分析結果,
    設置速度當量分析結果,
    設置當量詳情,
    設置簡碼效率分析結果,
    設置鍵位熱力分析結果,
    設置手感診斷分析結果,
  }

  const 當前鍵名 = 查找方案鍵名(方案列表, 當前方案)

  /** 導出與克隆都要這一份，收在一處免得兩邊各列各的 */
  const 當前分析結果 = {
    靜態重碼分析結果,
    動態選重分析結果,
    速度當量分析結果,
    簡碼效率分析結果,
    鍵位熱力分析結果,
  }

  // 加載預設方案（卡片點擊），返回是否成功將其設爲當前方案
  const 處理選擇方案 = async (方案鍵名: string): Promise<boolean> => {
    if (方案鍵名 === 當前鍵名 && 當前方案) return true
    const 方案名 = 方案列表.find(項 => 項.鍵名 === 方案鍵名)?.配置.元數據.方案名 ?? 方案鍵名
    設置加載中(true)
    設置頂欄方案載入名(方案名)
    try {
      await 等界面繪製()
      const 加載的數據 = await 加載方案(方案鍵名)
      const { 方案, 已載入結果 } = await 應用方案數據(加載的數據, 方案Setters)
      const 完整提示 = 已載入結果.length > 0 ? `（包含${已載入結果.join('、')}結果）` : ''
      message.success(`已加載方案「${方案.元數據.方案名}」${完整提示}`)
      return true
    } catch (錯誤) {
      console.error('[HomePage] 加載方案失敗:', 錯誤)
      message.error(錯誤 instanceof Error ? 錯誤.message : '加載方案失敗')
      return false
    } finally {
      設置加載中(false)
      設置頂欄方案載入名(null)
    }
  }

  // 先把目標方案設爲當前方案，再打開指定窗口
  const 打開方案窗口 = async (
    準備: () => boolean | Promise<boolean>,
    設置窗口: (值: boolean) => void
  ) => {
    if (await 準備()) 設置窗口(true)
  }

  // 新建空白方案（與頂欄「新建」按鈕同一套邏輯）
  const 處理新建方案 = () => {
    清空所有Atom(方案Setters)
    const 新方案 = 創建空白方案()
    設置當前方案(新方案)
    設置本地方案列表(prev => [...prev, 新方案])
    設置當前本地方案標識符(新方案.元數據.標識符)
    message.success('已創建新方案')
  }

  // 克隆當前方案：原方案快照 + 當前方案改爲克隆名，都帶上測評結果
  const 處理克隆方案 = async (方案: 方案配置介面): Promise<void> => {
    const 現在 = new Date().toISOString()
    const 快照結果 = 收集測評結果(當前分析結果)

    // 1. 源方案快照存入本地方案列表（若源是按鍵名加載的預設方案，這一步让它成爲可持久化本地方案）
    const 快照: 方案配置介面 = { ...方案, 測評結果: 快照結果 }
    const 原標識符 = 方案.元數據.標識符
    設置本地方案列表(prev => {
      const 已存在 = prev.some(s => s.元數據.標識符 === 原標識符)
      return 已存在 ? prev.map(s => (s.元數據.標識符 === 原標識符 ? 快照 : s)) : [...prev, 快照]
    })

    // 2. 克隆體作爲新的當前方案
    const 新標識符 = 生成本地標識符()
    const 新方案名 = 方案.元數據.方案名 + 生成克隆後綴()
    const 克隆方案: 方案配置介面 = {
      ...方案,
      元數據: {
        ...方案.元數據,
        方案名: 新方案名,
        標識符: 新標識符,
        創建時間: 現在,
        更新時間: 現在,
      },
      測評結果: 快照結果,
    }
    設置本地方案列表(prev => [...prev.filter(s => s.元數據.標識符 !== 新標識符), 克隆方案])
    await 應用方案數據(克隆方案, 方案Setters)
    設置當前本地方案標識符(新標識符)
    message.success(`已克隆爲「${新方案名}」`)
  }

  // 切換本地方案，返回是否成功
  const 處理切換本地方案 = async (標識符: string): Promise<boolean> => {
    if (標識符 === 當前本地方案標識符 && 當前方案) return true
    const 目標 = 本地方案列表.find(s => s.元數據.標識符 === 標識符)
    if (!目標) return false
    await 應用方案數據(目標, 方案Setters)
    設置當前本地方案標識符(標識符)
    message.success(`已切換到「${目標.元數據.方案名}」`)
    return true
  }

  // 删除本地方案
  const 處理删除本地方案 = async (標識符: string) => {
    const 被删 = 本地方案列表.find(s => s.元數據.標識符 === 標識符)
    const 新列表 = 本地方案列表.filter(s => s.元數據.標識符 !== 標識符)
    設置本地方案列表(新列表)
    if (標識符 === 當前本地方案標識符) {
      if (新列表.length > 0) {
        const 末尾 = 新列表[新列表.length - 1]!
        await 應用方案數據(末尾, 方案Setters)
        設置當前本地方案標識符(末尾.元數據.標識符)
      } else {
        清空所有Atom(方案Setters)
        設置當前方案(null)
        設置當前本地方案標識符(null)
      }
    }
    message.success(`已删除「${被删?.元數據.方案名 ?? '方案'}」`)
  }

  const 更新元數據 = (字段名: keyof 方案配置介面['元數據'], 值: string | string[]) => {
    if (!當前方案) return
    設置當前方案({
      ...當前方案,
      元數據: {
        ...當前方案.元數據,
        [字段名]: 值,
        更新時間: new Date().toISOString(),
      },
    })
  }

  const 更新方案參數 = <K extends keyof 方案配置介面['方案參數']>(
    字段名: K,
    值: 方案配置介面['方案參數'][K]
  ) => {
    if (!當前方案) return
    設置當前方案({
      ...當前方案,
      方案參數: {
        ...當前方案.方案參數,
        [字段名]: 值,
      },
      元數據: {
        ...當前方案.元數據,
        更新時間: new Date().toISOString(),
      },
    })
  }

  const 更新選重鍵 = (位次: string, 按鍵: string) => {
    if (!當前方案) return
    const 新表 = { ...(當前方案.方案參數.選重鍵表 ?? {}) }
    const 值 = 按鍵.trim()
    if (值 === '') delete 新表[位次]
    else 新表[位次] = 值
    更新方案參數('選重鍵表', 新表)
  }

  const 選重鍵衝突列表 = (() => {
    const 全碼表 = 碼表數據?.全碼加選重鍵表
    const 選重鍵表 = 當前方案?.方案參數.選重鍵表
    if (!全碼表 || !選重鍵表) return []
    const 編碼用鍵 = new Set<string>()
    for (const codes of 全碼表.values()) {
      const code = codes?.[0]
      if (!code) continue
      for (const ch of code.replace(/[0-9]+$/, '').replace(/_/g, '')) 編碼用鍵.add(ch)
    }
    return [...new Set(Object.values(選重鍵表))].filter(鍵 => 編碼用鍵.has(鍵))
  })()

  return (
    <Page className="home-root">
      {/* 本地方案区 */}
      {本地方案列表.length > 0 && (
        <div>
          <SectionHead>
            <SectionTitle level={4}>本地方案</SectionTitle>
          </SectionHead>
          <SchemeGrid>
            {本地方案列表.map(方案 => {
              const 標識符 = 方案.元數據.標識符
              const 活化 = 標識符 === 當前本地方案標識符
              return (
                <SchemeCard
                  key={標識符}
                  方案={方案}
                  活化={活化}
                  禁用={方案載入中}
                  作者缺省="本地"
                  onClick={() => void 處理切換本地方案(標識符)}
                  操作={[
                    {
                      key: 'parse',
                      title: '碼表解析',
                      icon: <UploadOutlined />,
                      onClick: () =>
                        void 打開方案窗口(() => 處理切換本地方案(標識符), 設置碼表解析窗口),
                    },
                    {
                      key: 'config',
                      title: '配置此方案',
                      icon: <SettingOutlined />,
                      onClick: () =>
                        void 打開方案窗口(() => 處理切換本地方案(標識符), 設置配置窗口),
                    },
                    {
                      key: 'clone',
                      title: '克隆',
                      icon: <CopyOutlined />,
                      onClick: () => void 處理克隆方案(方案),
                    },
                    {
                      key: 'delete',
                      title: '删除',
                      icon: <DeleteOutlined />,
                      danger: true,
                      confirm: '删除此本地方案？',
                      onClick: () => void 處理删除本地方案(標識符),
                    },
                  ]}
                />
              )
            })}
          </SchemeGrid>
        </div>
      )}

      {/* 预设方案卡片网格 */}
      <div>
        <SectionHead>
          <SectionTitle level={4}>預設方案</SectionTitle>
        </SectionHead>
        <SchemeGrid>
          {方案列表.map((項: 方案列表項介面) => {
            const 活化 = 項.鍵名 === 當前鍵名
            return (
              <SchemeCard
                key={項.鍵名}
                方案={項.配置}
                活化={活化}
                禁用={方案載入中}
                onClick={() => void 處理選擇方案(項.鍵名)}
                操作={[
                  {
                    key: 'parse',
                    title: '碼表解析',
                    icon: <UploadOutlined />,
                    onClick: () => void 打開方案窗口(() => 處理選擇方案(項.鍵名), 設置碼表解析窗口),
                  },
                  {
                    key: 'config',
                    title: '配置此方案',
                    icon: <SettingOutlined />,
                    onClick: () => void 打開方案窗口(() => 處理選擇方案(項.鍵名), 設置配置窗口),
                  },
                  {
                    key: 'clone',
                    title: '克隆爲本地方案',
                    icon: <CopyOutlined />,
                    onClick: () => void 處理克隆方案(項.配置),
                  },
                ]}
              />
            )
          })}
          {/* 新建方案入口 */}
          <NewSchemeCard type="button" onClick={處理新建方案} disabled={方案載入中}>
            <PlusCircleOutlined />
            <span>新建空白方案</span>
          </NewSchemeCard>
        </SchemeGrid>
      </div>

      {/* 當前方案配置窗口 */}
      <Modal
        title={`當前方案配置 · ${當前方案?.元數據.方案名 ?? ''}`}
        open={配置窗口 && !!當前方案}
        onCancel={() => 設置配置窗口(false)}
        footer={null}
        width={880}
      >
        {配置窗口 && 當前方案 && (
          <Suspense fallback={<Spin style={{ display: 'block', margin: '48px auto' }} />}>
            <懶加載配置面板
              當前方案={當前方案}
              即時設置方案={方案 => 設置當前方案(方案)}
              更新元數據={更新元數據}
              更新方案參數={更新方案參數}
              更新選重鍵={更新選重鍵}
              選重鍵衝突列表={選重鍵衝突列表}
            />
          </Suspense>
        )}
      </Modal>

      {/* 碼表解析窗口 */}
      <Modal
        title="碼表解析"
        open={碼表解析窗口}
        onCancel={() => 設置碼表解析窗口(false)}
        footer={null}
        width={1000}
        styles={{ body: { paddingTop: 12 } }}
      >
        {碼表解析窗口 && (
          <Suspense fallback={<Spin style={{ display: 'block', margin: '48px auto' }} />}>
            <懶加載碼表解析 />
          </Suspense>
        )}
      </Modal>
    </Page>
  )
}

export default HomePage
