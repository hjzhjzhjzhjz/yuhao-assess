import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import type { TableColumnsType, TableColumnType } from 'antd'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Grid,
  Input,
  Modal,
  message,
  Segmented,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd'
import { useAtom, useAtomValue } from 'jotai'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import styled from 'styled-components'
import { 選中對比方案鍵名列表原子狀態 } from '@/atoms/comparison'
import type { 動態選重分析結果介面 } from '@/atoms/dynamicDuplicate'
import { 動態選重分析原子狀態 } from '@/atoms/dynamicDuplicate'
import type { 手感診斷結果介面 } from '@/atoms/fingeringDiagnosis'
import { 手感診斷分析原子狀態 } from '@/atoms/fingeringDiagnosis'
import {
  本地方案列表原子狀態,
  當前本地方案標識符原子狀態,
  選中對比本地方案標識符列表原子狀態,
} from '@/atoms/localSchemes'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 整句測評摘要原子狀態 } from '@/atoms/sentenceSummary'
import type {
  N值簡碼效率結果介面,
  單個字頻簡碼效率結果介面,
  簡碼效率分析結果介面,
} from '@/atoms/shortCodeEfficiency'
import { 簡碼效率分析原子狀態 } from '@/atoms/shortCodeEfficiency'
import type { 速度當量分析結果介面 } from '@/atoms/speedEquivalent'
import { 速度當量分析原子狀態 } from '@/atoms/speedEquivalent'
import type { 靜態重碼分析結果介面 } from '@/atoms/staticDuplicate'
import { 靜態重碼分析原子狀態 } from '@/atoms/staticDuplicate'
import { 累積漢字集名稱型别 } from '@/services/charsetService'
import {
  取手感分項摘要,
  type 字根手感分析結果介面,
  type 手感字頻來源,
} from '@/services/fingeringDiagnosisService'
import { type 内置方案配置, 加載方案, 獲取内置方案列表 } from '@/services/schemeService'
import { 當前算法版本 } from '@/services/sentenceAlgorithmVersion'
import type { 整句指標摘要介面, 整句測評摘要介面 } from '@/services/sentenceEvaluationService'
import type { 全碼簡碼型别, 字頻來源型别 } from '@/types'
import {
  取可編碼句準率,
  取可編碼置信區間,
  取嚴格句準率,
  取嚴格置信區間,
  是否標緑最優,
  置信區間重疊,
} from '@/utils/comparisonSentenceMetrics'

const { Title, Paragraph, Text } = Typography

/* 内容區（MainLayout 的 ContentInner）已自帶 24px 内邊距（窄屏 12px）與 1800px 限寬，
   這裏不再套一層 padding，否則寬表白白少 48px 可用寬度。 */
const 頁面容器 = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`

/* 工具列：左邊設定、右邊動作；窄屏自動換行 */
const 工具列 = styled.div`
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
`

const 工具列設定 = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
`

const 工具列行 = styled.div`
  display: flex;
  align-items: center;
  gap: 8px 12px;
  flex-wrap: wrap;
`

/* 卡片右上角的補充説明：窄屏會把卡片標題擠成省略號，直接收起來 */
const 卡片補充 = styled.span`
  @media (max-width: 576px) {
    display: none;
  }
`

// 主題色：集中管理，避免多處硬編碼
const 主題色 = {
  青瓷緑: '#1d756b',
  正文: 'rgba(28, 43, 45, 0.82)',
  次要文字: 'rgba(28, 43, 45, 0.68)',
  載入遮罩: 'rgba(245, 242, 234, 0.86)',
} as const

/* 分析類型切换控件：桌面用 Segmented；窄於 768 時改成按鈕組——
   選項多，Segmented 在 576~768 之間的平板會被擠出容器。 */
const 分析類型手機容器 = styled.div`
  display: none;

  @media (max-width: 768px) {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 8px;
    width: 100%;
  }

  /* 選項两列排開會剩單數，最後一個鋪滿整行，不留半格空位 */
  & > button:last-child:nth-child(odd) {
    @media (max-width: 768px) {
      grid-column: 1 / -1;
    }
  }
`

const 分析類型手機按鈕 = styled.button<{ $選中: boolean }>`
  min-height: 40px;
  padding: 8px 10px;
  border: 1px solid ${p => (p.$選中 ? 主題色.青瓷緑 : '#d9d9d9')};
  border-radius: 6px;
  background: ${p => (p.$選中 ? 主題色.青瓷緑 : '#fff')};
  color: ${p => (p.$選中 ? '#fff' : 主題色.正文)};
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.2s;

  &:active {
    opacity: 0.75;
  }
`

// 桌面端的分析類型行（標籤 + Segmented）在手机上隐藏，改用上面的两列按钮组
const 分析類型桌面控件 = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;

  @media (max-width: 768px) {
    display: none;
  }
`

// 可横滑容器：字頻來源等选项较多的 Segmented 在手机上允许横向滑动，避免末项被裁剪
const 横滑容器 = styled.div`
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  & > .ant-segmented {
    width: max-content;
    max-width: none;
  }
`

// 覆蓋率閾值
const 靜態重碼分析字集覆蓋率閾值 = 0.99 // 低於此覆蓋率的字集將被標記爲「缺字」
const 動態重碼分析字集覆蓋率閾值 = 0.975 // 低於此覆蓋率的字集將被標記爲「缺字」

// 動態選重字頻來源對應的字集（用於覆蓋率判定）
const 動態選重字頻對應字集: Record<string, 累積漢字集名稱型别> = {
  知乎簡體: '通用規範',
  北語簡體: '通用規範',
  臺標繁體: '常用國字',
  古籍繁體: '常用國字',
  繁簡聯合: 'CJK基本',
}

// 字符集配置（靜態重碼字數、靜態選重個數共用）
interface 字符集配置項 {
  key: string
  title: string
  dataKey: 累積漢字集名稱型别
}
const 字符集配置表: 字符集配置項[] = [
  { key: 'gb2312', title: 'GB2312', dataKey: 'GB2312' },
  { key: 'tonggui', title: '通用規範', dataKey: '通用規範' },
  { key: 'guozi', title: '常用國字', dataKey: '常用國字' },
  { key: 'cjk-basic', title: 'CJK基本', dataKey: 'CJK基本' },
  { key: 'cjk-b', title: 'CJK擴B', dataKey: '到CJK擴B' },
  { key: 'cjk-h', title: 'CJK擴H', dataKey: '到CJK擴H' },
  { key: 'cjk-j', title: 'CJK擴J', dataKey: '到CJK擴J' },
]

// 字頻來源 → 當量鍵名前綴
const 字頻前綴映射: Record<字頻來源型别, string> = {
  知乎簡體: '知乎簡體字頻',
  北語簡體: '北語簡體字頻',
  臺標繁體: '臺標繁體字頻',
  古籍繁體: '古籍繁體字頻',
  繁簡聯合: '繁簡聯合字頻',
}

// 字頻來源 → 簡碼效率鍵名
const 字頻鍵名映射: Record<字頻來源型别, string> = {
  知乎簡體: '知乎簡體字頻下之簡碼效率',
  北語簡體: '北語簡體字頻下之簡碼效率',
  臺標繁體: '臺標繁體字頻下之簡碼效率',
  古籍繁體: '古籍繁體字頻下之簡碼效率',
  繁簡聯合: '繁簡聯合字頻下之簡碼效率',
}

// 字頻來源 → 方案存檔中「字根手感.各字頻」的鍵名
const 手感字頻鍵映射: Record<字頻來源型别, 手感字頻來源> = {
  知乎簡體: '知乎簡體字頻',
  北語簡體: '北語簡體字頻',
  臺標繁體: '臺標繁體字頻',
  古籍繁體: '古籍繁體字頻',
  繁簡聯合: '繁簡聯合字頻',
}

// 當量類型配置
const 當量配置 = [
  { key: 'full-equiv', title: '全碼當量', suffix: '全碼速度當量' },
  { key: 'first-short-equiv', title: '一級簡碼當量', suffix: '一級簡碼速度當量' },
  { key: 'second-short-equiv', title: '二級簡碼當量', suffix: '二級簡碼速度當量' },
  { key: 'all-short-equiv', title: '全部簡碼當量', suffix: '全部簡碼速度當量' },
]

// 動態重碼率字頻來源配置（frequency-desc 與 original-order 兩版）
const 動態重碼率配置 = [
  { key: 'zhihu', title: '知乎簡體', dataKey: '知乎簡體動態選重率' },
  { key: 'sc', title: '北語簡體', dataKey: '北語簡體動態選重率' },
  { key: 'tc', title: '臺標繁體', dataKey: '臺標繁體動態選重率' },
  { key: 'guji', title: '古籍繁體', dataKey: '古籍繁體動態選重率' },
  { key: 'fanjian', title: '繁簡聯合', dataKey: '繁簡聯合動態選重率' },
]
const 動態重碼率原序配置 = [
  { key: 'zhihu-orig', title: '知乎簡體', dataKey: '知乎簡體動態選重率原序' },
  { key: 'sc-orig', title: '北語簡體', dataKey: '北語簡體動態選重率原序' },
  { key: 'tc-orig', title: '臺標繁體', dataKey: '臺標繁體動態選重率原序' },
  { key: 'guji-orig', title: '古籍繁體', dataKey: '古籍繁體動態選重率原序' },
  { key: 'fanjian-orig', title: '繁簡聯合', dataKey: '繁簡聯合動態選重率原序' },
]

// 簡碼效率 N 值配置
const N值配置 = [
  { key: 'n0', title: '0簡碼', N值: 0 },
  { key: 'n25', title: '25簡碼', N值: 25 },
  { key: 'n50', title: '50簡碼', N值: 50 },
  { key: 'n100', title: '100簡碼', N值: 100 },
  { key: 'n200', title: '200簡碼', N值: 200 },
  { key: 'n500', title: '500簡碼', N值: 500 },
]

// 分析型别
// 速度當量與簡碼效率共用同一個字頻來源，合成一張表看更直觀
type 分析型别 =
  | '靜態重碼'
  | '靜態選重個數'
  | '頻率降序動態選重'
  | '原始碼表動態選重'
  | '當量與效率'
  | '字根手感'
  | '整句測評'

// 分段控制器選項
const 分析類型選項: { label: string; value: 分析型别 }[] = [
  { label: '靜態重碼字數', value: '靜態重碼' },
  { label: '靜態選重個數', value: '靜態選重個數' },
  { label: '頻率降序動重', value: '頻率降序動態選重' },
  { label: '原始碼表動重', value: '原始碼表動態選重' },
  { label: '當量與效率', value: '當量與效率' },
  { label: '字根手感', value: '字根手感' },
  { label: '整句測評', value: '整句測評' },
]

// 表格卡片標題用全名——分段控件爲了省寬度用了縮寫，卡片上補齊並帶上單位
const 分析類型全名: Record<分析型别, string> = {
  靜態重碼: '靜態重碼字數',
  靜態選重個數: '靜態選重個數',
  頻率降序動態選重: '頻率降序動態選重（‱，越低越少選重）',
  原始碼表動態選重: '原始碼表動態選重（‱，越低越少選重）',
  當量與效率: '速度當量與簡碼效率（越低越快、碼長越短）',
  字根手感: '字根手感（差手感加權頻率佔比 %，越低越順手）',
  整句測評: '整句測評（nova-eval 全量語料；句準率越高越好，按鍵與碼長越低越好）',
}

const 字頻來源選項: { label: string; value: 字頻來源型别 }[] = [
  { label: '知乎簡體', value: '知乎簡體' },
  { label: '北語簡體', value: '北語簡體' },
  { label: '臺標繁體', value: '臺標繁體' },
  { label: '古籍繁體', value: '古籍繁體' },
  { label: '繁簡聯合', value: '繁簡聯合' },
]
// 對比方案數據介面
interface 對比方案數據介面 {
  唯一鍵: string // 用於 React key，格式：方案名-current 或 方案名-builtin
  方案名: string
  顯示名稱: string // 顯示用的名稱，當前方案會添加 "(當前方案)" 後綴
  是否當前方案: boolean
  選重編碼化?: boolean // 是否啓用選重編碼化（影響重碼計算的可比性）
  出簡不出全?: boolean // 是否「出簡不出全」（影響重碼計算的可比性）
  碼表哈希?: string // 用於去重判斷
  標識符?: string // 方案唯一標識，用於跨「當前/本地/内置」去重
  動態選重分析?: 動態選重分析結果介面 | null
  靜態重碼分析?: 靜態重碼分析結果介面 | null
  速度當量分析?: 速度當量分析結果介面 | null
  簡碼效率分析?: 簡碼效率分析結果介面 | null
  字根手感分析?: 字根手感分析結果介面 | null
  整句測評?: 整句測評摘要介面 | null
}

/** 當前方案的存檔字根手感 + 剛算完的單一來源；同來源以新算的爲準 */
function 合併當前字根手感(
  已存: 字根手感分析結果介面 | undefined,
  診斷: 手感診斷結果介面 | null
): 字根手感分析結果介面 | null {
  if (!診斷) return 已存 ?? null
  const 新來源 = {
    全碼: 取手感分項摘要(診斷.全碼),
    簡碼: 取手感分項摘要(診斷.簡碼),
  }
  return {
    各字頻: {
      ...(已存?.各字頻 ?? {}),
      [診斷.字頻來源]: 新來源,
    },
    更新時間: 診斷.更新時間,
  }
}

// 在方案名後追加標記符號：
// † = 出簡不出全；‡ = 選重編碼化
const 渲染方案名 = (_: unknown, record: 對比方案數據介面) => {
  const 標記: string[] = []
  if (record.出簡不出全) 標記.push('†')
  if (record.選重編碼化) 標記.push('‡')
  const 名稱 = 標記.length === 0 ? record.顯示名稱 : `${record.顯示名稱} ${標記.join('')}`
  return record.是否當前方案 ? (
    <span>
      {名稱}{' '}
      <Tag color={主題色.青瓷緑} style={{ marginInlineEnd: 0 }}>
        當前
      </Tag>
    </span>
  ) : (
    名稱
  )
}

// 帶「數值提取器」的列：高亮直接取原始數值，不再解析渲染後的字符串
type 數值提取器 = (record: 對比方案數據介面) => number | undefined
type 對比列 = TableColumnType<對比方案數據介面> & {
  提取數值?: 數值提取器
  /** 高亮方向：缺省 '低'（越小越好），句準率等越高越好用 '高' */
  最優方向?: '低' | '高'
  /** 可選：提供置信區間時，最優值與次優 CI 重疊會附加 † 提示 */
  置信區間?: (record: 對比方案數據介面) => [number, number] | null
}

// 分組表頭：全碼 / 簡碼 兩組同表並列，不再需要切換
type 對比列組 = {
  title: string
  key: string
  children: 對比列[]
}
const 建分組 = (標題: string, 子列: 對比列[]): 對比列組 => ({
  title: 標題,
  key: `組-${標題}`,
  children: 子列,
})

// 方案名列（所有表格共用）
const 方案名列: 對比列 = {
  title: '方案名',
  dataIndex: '顯示名稱',
  key: '顯示名稱',
  fixed: 'left',
  render: 渲染方案名,
}

// 從靜態重碼分析取數值，覆盖率不足或缺失時返回 undefined
type 靜態數值鍵 = '全碼重碼字數' | '簡碼重碼字數' | '全碼重碼組數' | '簡碼重碼組數'
const 取靜態數值 = (
  record: 對比方案數據介面,
  dataKey: 累積漢字集名稱型别,
  鍵: 靜態數值鍵
): number | undefined => {
  const data = record.靜態重碼分析?.[dataKey]
  if (!data) return undefined
  const 覆蓋率 = data.字集覆蓋率
  if (覆蓋率 !== undefined && 覆蓋率 < 靜態重碼分析字集覆蓋率閾值) return undefined
  return data[鍵] ?? undefined
}

// 靜態類列通用的「缺字/缺失」展示
const 靜態缺失顯示 = (record: 對比方案數據介面, dataKey: 累積漢字集名稱型别): string => {
  const data = record.靜態重碼分析?.[dataKey]
  if (!data) return '-'
  const 覆蓋率 = data.字集覆蓋率
  return 覆蓋率 !== undefined && 覆蓋率 < 靜態重碼分析字集覆蓋率閾值 ? '缺字' : '-'
}

const ComparisonPage: React.FC = () => {
  // 手機上方案名列要收窄，否則 366px 的屏寬全被它佔掉、看不到數據列
  const 屏幕 = Grid.useBreakpoint()
  const 手機 = 屏幕.md === false

  const [當前方案] = useAtom(當前方案原子狀態)
  const 動態選重分析結果 = useAtomValue(動態選重分析原子狀態)
  const 靜態重碼分析結果 = useAtomValue(靜態重碼分析原子狀態)
  const 速度當量分析結果 = useAtomValue(速度當量分析原子狀態)
  const 簡碼效率分析結果 = useAtomValue(簡碼效率分析原子狀態)
  const 手感診斷分析結果 = useAtomValue(手感診斷分析原子狀態)
  const 整句摘要結果 = useAtomValue(整句測評摘要原子狀態)

  const [内置方案列表, 設置内置方案列表] = useState<内置方案配置[]>([])
  const [選中對比方案鍵名列表, 設置選中對比方案鍵名列表] = useAtom(選中對比方案鍵名列表原子狀態)
  const [臨時已選方案鍵名列表, 設置臨時已選方案鍵名列表] = useState<string[]>([])
  const [對比方案列表, 設置對比方案列表] = useState<對比方案數據介面[]>([])
  const [顯示選擇彈窗, 設置顯示選擇彈窗] = useState(false)
  const [臨時搜索詞, 設置臨時搜索詞] = useState('')
  const [載入進度, 設置載入進度] = useState<{ 當前: number; 總數: number; 名稱: string } | null>(
    null
  )
  /** 確認選擇後，等這輪下載結束再提示；進頁和依賴變化觸發的重載不提示 */
  const 完成後提示 = useRef(false)

  // 本地方案
  const 本地方案列表 = useAtomValue(本地方案列表原子狀態)
  const 當前本地方案標識符 = useAtomValue(當前本地方案標識符原子狀態)
  const [選中本地方案標識符列表, 設置選中本地方案標識符列表] =
    useAtom(選中對比本地方案標識符列表原子狀態)
  const [臨時已選本地方案標識符列表, 設置臨時已選本地方案標識符列表] = useState<string[]>([])

  // 本地方案列表變化時，自動將新增方案加入選中列表
  useEffect(() => {
    const 所有標識符 = 本地方案列表.map(s => s.元數據.標識符)
    設置選中本地方案標識符列表(prev => {
      const 新增 = 所有標識符.filter(id => !prev.includes(id))
      const 保留 = prev.filter(id => 所有標識符.includes(id))
      return [...保留, ...新增]
    })
  }, [本地方案列表, 設置選中本地方案標識符列表])

  // 三層選擇狀態
  const [當前分析類型, 設置當前分析類型] = useState<分析型别>('靜態重碼')
  const [當前字頻來源, 設置當前字頻來源] = useState<字頻來源型别>('知乎簡體')

  // 加載内置方案列表
  useEffect(() => {
    const 加載列表 = async () => {
      const 列表 = await 獲取内置方案列表()
      設置内置方案列表(列表)
    }
    加載列表()
  }, [])

  // 刷新對比數據：用計數器觸發 useEffect 重新執行
  const [刷新計數, 設置刷新計數] = useState(0)
  const 刷新對比數據 = () => {
    設置刷新計數(c => c + 1)
  }

  // 加載對比方案數據（内聯於 useEffect 避免閉包問題）
  useEffect(() => {
    if (内置方案列表.length === 0) return

    // 清理持久化列表裏已經不存在的内置方案鍵
    const 有效鍵名列表 = 選中對比方案鍵名列表.filter(key => 内置方案列表.some(b => b.key === key))
    if (有效鍵名列表.length !== 選中對比方案鍵名列表.length) {
      設置選中對比方案鍵名列表(有效鍵名列表)
      return
    }

    let 已取消 = false

    const 執行加載 = async () => {
      const 要提示 = 完成後提示.current
      const 結果列表: 對比方案數據介面[] = []
      const 已見哈希 = new Set<string>()
      const 已見標識符 = new Set<string>()

      const 加入 = (項: 對比方案數據介面): boolean => {
        if (項.碼表哈希 && 已見哈希.has(項.碼表哈希)) return false
        if (項.標識符 && 已見標識符.has(項.標識符)) return false
        if (項.碼表哈希) 已見哈希.add(項.碼表哈希)
        if (項.標識符) 已見標識符.add(項.標識符)
        結果列表.push(項)
        return true
      }

      // 添加當前方案（如果存在且有分析數據）
      if (當前方案 && (動態選重分析結果 || 靜態重碼分析結果)) {
        加入({
          唯一鍵: `${當前方案.元數據.方案名}-current`,
          方案名: 當前方案.元數據.方案名,
          顯示名稱: `${當前方案.元數據.方案名}（當前方案）`,
          是否當前方案: true,
          標識符: 當前方案.元數據.標識符,
          選重編碼化: !!當前方案.方案參數.選重編碼化,
          出簡不出全: !!當前方案.方案參數.出簡不出全,
          碼表哈希: 當前方案.碼表元數據?.哈希值,
          動態選重分析: 動態選重分析結果,
          靜態重碼分析: 靜態重碼分析結果,
          速度當量分析: 速度當量分析結果,
          簡碼效率分析: 簡碼效率分析結果,
          字根手感分析: 合併當前字根手感(當前方案.測評結果?.字根手感, 手感診斷分析結果),
          整句測評: 整句摘要結果 ?? 當前方案.測評結果?.整句測評 ?? null,
        })
      }

      // 添加選中的本地方案（排除當前激活的本地方案，它已以「當前方案」形式加入）
      for (const 本地方案 of 本地方案列表) {
        const 標識符 = 本地方案.元數據.標識符
        if (!選中本地方案標識符列表.includes(標識符)) continue
        if (標識符 === 當前本地方案標識符) continue
        const 方案名 = 本地方案.元數據.方案名
        加入({
          唯一鍵: `local-${標識符}`,
          方案名,
          顯示名稱: `${方案名}（本地）`,
          是否當前方案: false,
          標識符,
          選重編碼化: !!本地方案.方案參數.選重編碼化,
          出簡不出全: !!本地方案.方案參數.出簡不出全,
          碼表哈希: 本地方案.碼表元數據?.哈希值,
          動態選重分析: 本地方案.測評結果?.動態選重分析 ?? null,
          靜態重碼分析: 本地方案.測評結果?.靜態重碼分析 ?? null,
          速度當量分析: 本地方案.測評結果?.速度當量分析 ?? null,
          簡碼效率分析: 本地方案.測評結果?.簡碼效率分析 ?? null,
          字根手感分析: 本地方案.測評結果?.字根手感 ?? null,
          整句測評: 本地方案.測評結果?.整句測評 ?? null,
        })
      }

      // 内置方案按需加載完整配置（含預先算好的測評結果）；方案列表原子只有輕量索引
      let 成功數 = 0
      const 失敗名單: string[] = []

      try {
        for (const [i, key] of 有效鍵名列表.entries()) {
          const 方案信息 = 内置方案列表.find(b => b.key === key)
          const 預覽名 = 方案信息?.name ?? key
          設置載入進度({ 當前: i + 1, 總數: 有效鍵名列表.length, 名稱: 預覽名 })
          if (已取消) return

          let 方案 = null as Awaited<ReturnType<typeof 加載方案>> | null
          try {
            方案 = await 加載方案(key)
          } catch {
            if (已取消) return
            失敗名單.push(預覽名)
            continue
          }
          if (已取消) return
          成功數++

          const 測評結果 = 方案.測評結果
          const 方案名 = 方案信息?.name || 方案.元數據.方案名
          加入({
            唯一鍵: `${方案名}-builtin-${key}`,
            方案名,
            顯示名稱: 方案名,
            是否當前方案: false,
            標識符: 方案.元數據.標識符,
            選重編碼化: !!方案.方案參數?.選重編碼化,
            出簡不出全: !!方案.方案參數?.出簡不出全,
            碼表哈希: 方案.碼表元數據?.哈希值,
            動態選重分析: 測評結果?.動態選重分析 || null,
            靜態重碼分析: 測評結果?.靜態重碼分析 || null,
            速度當量分析: 測評結果?.速度當量分析 || null,
            簡碼效率分析: 測評結果?.簡碼效率分析 || null,
            字根手感分析: 測評結果?.字根手感 || null,
            整句測評: 測評結果?.整句測評 || null,
          })
        }

        if (已取消) return
        設置對比方案列表(結果列表)
        if (要提示) {
          完成後提示.current = false
          if (有效鍵名列表.length === 0) {
            message.success('已更新對比方案列表')
          } else if (失敗名單.length > 0) {
            message.warning(
              `已載入 ${成功數} 個對比方案；${失敗名單.join('、')} 未能讀取，可點「刷新」重試`
            )
          } else {
            message.success(`已載入 ${成功數} 個對比方案`)
          }
        }
      } finally {
        if (!已取消) 設置載入進度(null)
      }
    }

    執行加載()
    return () => {
      已取消 = true
    }
  }, [
    刷新計數,
    當前方案,
    動態選重分析結果,
    靜態重碼分析結果,
    速度當量分析結果,
    簡碼效率分析結果,
    手感診斷分析結果,
    整句摘要結果,
    選中對比方案鍵名列表,
    内置方案列表,
    本地方案列表,
    選中本地方案標識符列表,
    當前本地方案標識符,
    設置選中對比方案鍵名列表,
  ])

  // 打開選擇彈窗時初始化臨時列表與搜索詞
  const 打開選擇彈窗 = () => {
    設置臨時已選方案鍵名列表(選中對比方案鍵名列表)
    設置臨時已選本地方案標識符列表(選中本地方案標識符列表)
    設置臨時搜索詞('')
    設置顯示選擇彈窗(true)
  }

  // 搜索詞過濾後的可見内置方案（全選/計數均以此爲準）
  const 過濾後内置方案 = useMemo(() => {
    const 詞 = 臨時搜索詞.trim().toLowerCase()
    if (!詞) return 内置方案列表
    return 内置方案列表.filter(
      s => s.name.toLowerCase().includes(詞) || (s.description ?? '').toLowerCase().includes(詞)
    )
  }, [内置方案列表, 臨時搜索詞])

  const 過濾鍵名 = 過濾後内置方案.map(s => s.key)
  const 過濾已選數 = 過濾鍵名.filter(k => 臨時已選方案鍵名列表.includes(k)).length

  // 全選/取消全選（只作用於當前可見的方案）
  const 處理全選 = (checked: boolean) => {
    if (checked) {
      設置臨時已選方案鍵名列表(prev => [...new Set([...prev, ...過濾鍵名])])
    } else {
      設置臨時已選方案鍵名列表(prev => prev.filter(k => !過濾鍵名.includes(k)))
    }
  }

  // 選擇方案
  const 處理方案選擇 = (key: string, checked: boolean) => {
    if (checked) {
      設置臨時已選方案鍵名列表([...臨時已選方案鍵名列表, key])
    } else {
      設置臨時已選方案鍵名列表(臨時已選方案鍵名列表.filter(k => k !== key))
    }
  }

  const 同一組 = (甲: string[], 乙: string[]) => {
    if (甲.length !== 乙.length) return false
    const 乙集合 = new Set(乙)
    return 甲.every(項 => 乙集合.has(項))
  }

  // 確認選擇的方案。下載還没開始，成功提示留到這輪加載結束
  const 確認選擇方案 = () => {
    const 内置未變 = 同一組(臨時已選方案鍵名列表, 選中對比方案鍵名列表)
    const 本地未變 = 同一組(臨時已選本地方案標識符列表, 選中本地方案標識符列表)
    設置顯示選擇彈窗(false)
    if (内置未變 && 本地未變) {
      message.success('已更新對比方案列表')
      return
    }
    完成後提示.current = true
    設置選中對比方案鍵名列表(臨時已選方案鍵名列表)
    設置選中本地方案標識符列表(臨時已選本地方案標識符列表)
  }

  // 靜態重碼字數表格列定義（全碼、簡碼兩組並列，各顯示 7 個字符集）
  const 獲取靜態重碼字數列 = (): TableColumnsType<對比方案數據介面> => {
    const 建一組 = (碼名稱: 全碼簡碼型别): 對比列[] => {
      const 碼類型: 靜態數值鍵 = 碼名稱 === '全碼' ? '全碼重碼字數' : '簡碼重碼字數'
      return 字符集配置表.map(({ key, title, dataKey }): 對比列 => ({
        title,
        key: `${碼名稱}-${key}`,
        sorter: (a, b) => {
          const a值 = 取靜態數值(a, dataKey, 碼類型)
          const b值 = 取靜態數值(b, dataKey, 碼類型)
          if (a值 === undefined) return 1
          if (b值 === undefined) return -1
          return a值 - b值
        },
        提取數值: record => 取靜態數值(record, dataKey, 碼類型),
        render: (_: unknown, record: 對比方案數據介面) =>
          取靜態數值(record, dataKey, 碼類型) ?? 靜態缺失顯示(record, dataKey),
      }))
    }

    return [
      方案名列,
      建分組('全碼', 建一組('全碼')),
      建分組('簡碼', 建一組('簡碼')),
    ] as TableColumnsType<對比方案數據介面>
  }

  // 靜態選重個數表格列定義（全碼、簡碼兩組並列）
  // 選重個數 = 重碼字數 - 重碼組數，爲運行時直接計算，不參與導入導出
  const 獲取靜態選重個數列 = (): TableColumnsType<對比方案數據介面> => {
    const 建一組 = (碼名稱: 全碼簡碼型别): 對比列[] => {
      const 字數鍵: 靜態數值鍵 = 碼名稱 === '全碼' ? '全碼重碼字數' : '簡碼重碼字數'
      const 組數鍵: 靜態數值鍵 = 碼名稱 === '全碼' ? '全碼重碼組數' : '簡碼重碼組數'

      const 計算 = (record: 對比方案數據介面, dataKey: 累積漢字集名稱型别): number | undefined => {
        const 字數 = 取靜態數值(record, dataKey, 字數鍵)
        const 組數 = 取靜態數值(record, dataKey, 組數鍵)
        if (字數 === undefined || 組數 === undefined) return undefined
        return 字數 - 組數
      }

      return 字符集配置表.map(({ key, title, dataKey }): 對比列 => ({
        title,
        key: `${碼名稱}-${key}`,
        sorter: (a, b) => {
          const a值 = 計算(a, dataKey)
          const b值 = 計算(b, dataKey)
          if (a值 === undefined) return 1
          if (b值 === undefined) return -1
          return a值 - b值
        },
        提取數值: record => 計算(record, dataKey),
        render: (_: unknown, record: 對比方案數據介面) => {
          const 值 = 計算(record, dataKey)
          return 值 !== undefined ? 值.toLocaleString() : 靜態缺失顯示(record, dataKey)
        },
      }))
    }

    return [
      方案名列,
      建分組('全碼', 建一組('全碼')),
      建分組('簡碼', 建一組('簡碼')),
    ] as TableColumnsType<對比方案數據介面>
  }

  /* 窄表（當量與效率 10 個數值列）的方案名列：定死寬度，剩下的寬度由數值列均分。
     不然 antd 會把方案名撑到 700+ px，數字全擠在最右邊。 */
  const 窄表方案列: 對比列 = { ...方案名列, width: 手機 ? 112 : 260 }

  /* 速度當量與簡碼效率合併成一張表：左組四檔當量、右組六檔 N 簡碼。
     兩者共用同一個字頻來源，拆成兩個頁籤只是多按一次，也看不出彼此的對應關係。 */
  const 獲取當量與效率列 = (字頻來源: 字頻來源型别): TableColumnsType<對比方案數據介面> => {
    const 前綴 = 字頻前綴映射[字頻來源]
    const 取當量 = (record: 對比方案數據介面, suffix: string): number | undefined =>
      (record.速度當量分析 as Record<string, number> | null)?.[`${前綴}${suffix}`]

    const 字頻鍵 = 字頻鍵名映射[字頻來源]
    const 取效率 = (record: 對比方案數據介面, N值: number): number | undefined => {
      const result = (
        record.簡碼效率分析 as Partial<Record<string, 單個字頻簡碼效率結果介面>> | null
      )?.[字頻鍵]?.N值結果?.find((r: N值簡碼效率結果介面) => r.最有效率的簡碼個數 === N值)
      return result?.字頻加權碼長
    }

    const 建數值列 = (
      key: string,
      title: string,
      取值: (record: 對比方案數據介面) => number | undefined
    ): 對比列 => ({
      title,
      key,
      sorter: (a, b) => {
        const a值 = 取值(a)
        const b值 = 取值(b)
        if (a值 === undefined) return 1
        if (b值 === undefined) return -1
        return a值 - b值
      },
      提取數值: 取值,
      render: (_: unknown, record: 對比方案數據介面) => {
        const 值 = 取值(record)
        return 值 !== undefined ? 值.toFixed(2) : '-'
      },
    })

    const 當量列 = 當量配置.map(({ key, title, suffix }) =>
      建數值列(key, title, record => 取當量(record, suffix))
    )
    const 效率列 = N值配置.map(({ key, title, N值 }) =>
      建數值列(key, title, record => 取效率(record, N值))
    )

    /* 手機上兩層表頭横向滚動後，上層分組標題會滚出視窗、只剩半截列名，很亂；
       窄屏直接攤平成一層表頭，分組靠列名自己帶（全碼當量 / 一級簡碼當量 / 0簡碼…）。 */
    if (手機) {
      return [窄表方案列, ...當量列, ...效率列] as TableColumnsType<對比方案數據介面>
    }

    return [
      窄表方案列,
      建分組('速度當量', 當量列),
      建分組('簡碼效率', 效率列),
    ] as TableColumnsType<對比方案數據介面>
  }

  // 字根手感列：全碼、簡碼各五列（差手感占比 + 四類加權頻率），百分比越低越順手
  const 獲取字根手感列 = (來源: 字頻來源型别): TableColumnsType<對比方案數據介面> => {
    const 來源鍵 = 手感字頻鍵映射[來源]
    const 取分項 = (record: 對比方案數據介面, 碼名稱: 全碼簡碼型别) =>
      record.字根手感分析?.各字頻?.[來源鍵]?.[碼名稱]

    const 建百分比列 = (
      key: string,
      title: string,
      取值: (record: 對比方案數據介面) => number | undefined
    ): 對比列 => ({
      title,
      key,
      sorter: (a, b) => {
        const a值 = 取值(a)
        const b值 = 取值(b)
        if (a值 === undefined) return 1
        if (b值 === undefined) return -1
        return a值 - b值
      },
      提取數值: 取值,
      render: (_: unknown, record: 對比方案數據介面) => {
        const 值 = 取值(record)
        return 值 !== undefined ? `${值.toFixed(2)}%` : '-'
      },
    })

    const 建一組 = (碼名稱: 全碼簡碼型别): 對比列[] => {
      const 占比列 = 建百分比列(`${碼名稱}-差手感占比`, '差手感占比', record => {
        const 值 = 取分項(record, 碼名稱)?.差手感占比
        return 值 !== undefined ? 值 * 100 : undefined
      })
      const 類别列 = (['大跨', '小跨', '干擾', '錯手'] as const).map(類别 =>
        建百分比列(`${碼名稱}-${類别}`, 類别, record => {
          const 值 = 取分項(record, 碼名稱)?.類别統計?.[類别]?.加權頻率
          return 值 !== undefined ? 值 * 100 : undefined
        })
      )
      return [占比列, ...類别列]
    }

    return [
      方案名列,
      建分組('全碼', 建一組('全碼')),
      建分組('簡碼', 建一組('簡碼')),
    ] as TableColumnsType<對比方案數據介面>
  }

  // 整句測評列：句準率等越高越好，全碼/簡碼的按鍵、碼長、當量、同指率越低越好
  const 獲取整句測評列 = (): TableColumnsType<對比方案數據介面> => {
    const 取摘要 = (record: 對比方案數據介面): 整句測評摘要介面 | null => record.整句測評 ?? null
    const 取分項 = (record: 對比方案數據介面, 碼名稱: 全碼簡碼型别): 整句指標摘要介面 | undefined =>
      取摘要(record)?.[碼名稱]

    const 建數值列 = (
      key: string,
      title: string,
      取值: (record: 對比方案數據介面) => number | undefined,
      格式: (值: number, record: 對比方案數據介面) => React.ReactNode,
      方向: '低' | '高' = '低',
      置信區間?: (record: 對比方案數據介面) => [number, number] | null
    ): 對比列 => ({
      title,
      key,
      最優方向: 方向,
      置信區間,
      // 高向指标首点即降序（最优在前），与「越高越好」一致；表格级默认仍是升序优先
      sortDirections:
        方向 === '高' ? ['descend', 'ascend', 'descend'] : ['ascend', 'descend', 'ascend'],
      sorter: (a, b) => {
        const a值 = 取值(a)
        const b值 = 取值(b)
        if (a值 === undefined) return 1
        if (b值 === undefined) return -1
        return a值 - b值
      },
      提取數值: 取值,
      render: (_: unknown, record: 對比方案數據介面) => {
        const 值 = 取值(record)
        return 值 !== undefined ? 格式(值, record) : '-'
      },
    })

    const 百分 = (值: number) => `${值.toFixed(2)}%`
    const 三位 = (值: number) => 值.toFixed(3)
    const 帶區間百分 =
      (取區間: (record: 對比方案數據介面) => [number, number] | null) =>
      (值: number, record: 對比方案數據介面) => {
        const 區間 = 取區間(record)
        return (
          <div>
            <div>{百分(值)}</div>
            {區間 && (
              <div style={{ fontSize: 10, fontWeight: 400, color: 主題色.次要文字 }}>
                95% CI {區間[0].toFixed(1)}–{區間[1].toFixed(1)}%
              </div>
            )}
          </div>
        )
      }
    const 可編碼置信 = (record: 對比方案數據介面) => 取可編碼置信區間(取摘要(record))
    const 嚴格置信 = (record: 對比方案數據介面) => 取嚴格置信區間(取摘要(record))

    const 句準列: 對比列[] = [
      建數值列(
        '可編碼句準率',
        '可編碼句準率',
        record => 取可編碼句準率(取摘要(record)),
        帶區間百分(可編碼置信),
        '高',
        可編碼置信
      ),
      建數值列(
        '嚴格句準率',
        '嚴格句準率',
        record => 取嚴格句準率(取摘要(record)),
        帶區間百分(嚴格置信),
        '高',
        嚴格置信
      ),
      建數值列('字準率', '字準率', record => 取摘要(record)?.句準.字準率, 百分, '高'),
      建數值列(
        '逐字首選句準率',
        '逐字首選·句準率',
        record => 取摘要(record)?.句準.逐字首選?.句準率,
        百分,
        '高'
      ),
      建數值列(
        '逐字首選字準率',
        '逐字首選·字準率',
        record => 取摘要(record)?.句準.逐字首選?.字準率,
        百分,
        '高'
      ),
      建數值列(
        '搜索誤差救回率',
        '搜索誤差·救回率',
        record => 取摘要(record)?.句準.搜索誤差?.救回率,
        (值, record) => {
          const 誤差 = 取摘要(record)?.句準.搜索誤差
          return (
            <div>
              <div>{百分(值)}</div>
              {誤差 && (
                <div style={{ fontSize: 10, fontWeight: 400, color: 主題色.次要文字 }}>
                  復算 {誤差.復算句數.toLocaleString()} · 救回 {誤差.救回句數.toLocaleString()} 句
                </div>
              )}
            </div>
          )
        },
        '高'
      ),
      建數值列(
        '提前上屏覆蓋率',
        '提前上屏·覆蓋率',
        record => 取摘要(record)?.句準.提前上屏?.覆蓋率,
        百分,
        '高'
      ),
      建數值列(
        '提前上屏準確率',
        '提前上屏·準確率',
        record => 取摘要(record)?.句準.提前上屏?.上屏準確率,
        (值, record) => {
          const 覆蓋 = 取摘要(record)?.句準.提前上屏?.覆蓋率
          return (
            <div>
              <div>{百分(值)}</div>
              {覆蓋 !== undefined && (
                <div style={{ fontSize: 10, fontWeight: 400, color: 主題色.次要文字 }}>
                  覆蓋 {覆蓋.toFixed(1)}%
                </div>
              )}
            </div>
          )
        },
        '高'
      ),
    ]

    const 建一組 = (碼名稱: 全碼簡碼型别): 對比列[] => [
      建數值列(`${碼名稱}-每字按鍵`, '每字按鍵', record => 取分項(record, 碼名稱)?.每字按鍵, 三位),
      建數值列(`${碼名稱}-每字碼長`, '每字碼長', record => 取分項(record, 碼名稱)?.每字碼長, 三位),
      建數值列(`${碼名稱}-選重率`, '選重率', record => 取分項(record, 碼名稱)?.選重率, 百分),
      建數值列(`${碼名稱}-鍵均當量`, '鍵均當量', record => 取分項(record, 碼名稱)?.鍵均當量, 三位),
      建數值列(`${碼名稱}-同指率`, '同指率', record => 取分項(record, 碼名稱)?.同指率, 百分),
    ]

    if (手機) {
      return [
        窄表方案列,
        ...句準列,
        ...建一組('全碼'),
        ...建一組('簡碼'),
      ] as TableColumnsType<對比方案數據介面>
    }

    return [
      窄表方案列,
      ...句準列,
      建分組('全碼', 建一組('全碼')),
      建分組('簡碼', 建一組('簡碼')),
    ] as TableColumnsType<對比方案數據介面>
  }

  // 動態重碼率列通用生成器（frequency-desc 與 original-order 共用，全碼/簡碼兩組並列）
  const 建立動態重碼率列 = (
    配置: readonly { key: string; title: string; dataKey: string }[]
  ): TableColumnsType<對比方案數據介面> => {
    const 建一組 = (碼名稱: 全碼簡碼型别): 對比列[] => {
      type 動態率分析 = Record<string, Record<string, number> | undefined>

      const 取值 = (
        record: 對比方案數據介面,
        title: string,
        dataKey: string
      ): number | undefined => {
        const 對應字集 = 動態選重字頻對應字集[title]
        if (對應字集) {
          const 覆蓋率 = record.靜態重碼分析?.[對應字集]?.字集覆蓋率
          if (覆蓋率 !== undefined && 覆蓋率 < 動態重碼分析字集覆蓋率閾值) return undefined
        }
        return (record.動態選重分析 as unknown as 動態率分析 | null)?.[dataKey]?.[碼名稱]
      }

      const 缺字顯示 = (record: 對比方案數據介面, title: string): string => {
        const 對應字集 = 動態選重字頻對應字集[title]
        if (對應字集) {
          const 覆蓋率 = record.靜態重碼分析?.[對應字集]?.字集覆蓋率
          if (覆蓋率 !== undefined && 覆蓋率 < 動態重碼分析字集覆蓋率閾值) return '缺字'
        }
        return '-'
      }

      return 配置.map(({ key, title, dataKey }): 對比列 => ({
        title,
        key: `${碼名稱}-${key}`,
        sorter: (a, b) => {
          const a值 = 取值(a, title, dataKey)
          const b值 = 取值(b, title, dataKey)
          if (a值 === undefined) return 1
          if (b值 === undefined) return -1
          return a值 - b值
        },
        提取數值: record => 取值(record, title, dataKey),
        render: (_: unknown, record: 對比方案數據介面) => {
          const 值 = 取值(record, title, dataKey)
          return 值 !== undefined ? `${(值 * 10000).toFixed(2)}‱` : 缺字顯示(record, title)
        },
      }))
    }

    return [
      方案名列,
      建分組('全碼', 建一組('全碼')),
      建分組('簡碼', 建一組('簡碼')),
    ] as TableColumnsType<對比方案數據介面>
  }

  // 給所有數值列包一層「最優值高亮」：該列最優方案的數字用青瓷緑加粗。
  // 所有指標都是越低越好：重碼/選重/動重越少越好，速度當量（加權按鍵成本）
  // 與簡碼效率（加權平均碼長）同樣越小越好，故最優值一律取最小值。
  // 數值直接從原始數據提取（提取數值），不再解析渲染後的字符串——後者遇到
  // toLocaleString 的千分位逗號（如 "1,234"）會被 parseFloat 錯當成 1。
  // 方案名列與 '-'/'缺字'（提取數值返回 undefined）不參與。
  type 渲染函數 = (value: unknown, record: 對比方案數據介面, index: number) => React.ReactNode
  const 高亮最優列 = (
    columns: TableColumnsType<對比方案數據介面>
  ): TableColumnsType<對比方案數據介面> => {
    if (!對比方案列表.length) return columns
    return columns.map(col => {
      // 分組列（全碼 / 簡碼）先下鑽到子列再逐列判斷
      const 子列 = (col as { children?: TableColumnsType<對比方案數據介面> }).children
      if (子列 && 子列.length > 0) {
        return {
          ...col,
          children: 高亮最優列(子列),
        } as TableColumnsType<對比方案數據介面>[number]
      }
      const 提取 = (col as 對比列).提取數值
      if (!提取 || !col.render) return col
      const 有效 = 對比方案列表
        .map(r => 提取(r))
        .filter((v): v is number => v !== undefined && Number.isFinite(v))
      if (!有效.length) return col
      const 方向 = (col as 對比列).最優方向 ?? '低'
      const 最優 = 方向 === '高' ? Math.max(...有效) : Math.min(...有效)
      const 可標緑 = 是否標緑最優(有效)
      const 置信 = (col as 對比列).置信區間
      let 最優與次優重疊 = false
      if (置信 && 有效.length > 1) {
        const 帶區間 = 對比方案列表
          .map(r => ({ 值: 提取(r), 區間: 置信(r) }))
          .filter(
            (項): 項 is { 值: number; 區間: [number, number] } =>
              項.值 !== undefined && Number.isFinite(項.值) && 項.區間 !== null
          )
          .sort((a, b) => (方向 === '高' ? b.值 - a.值 : a.值 - b.值))
        const 次優 = 帶區間.find(項 => 項.值 !== 帶區間[0]?.值)
        if (帶區間[0] && 次優) 最優與次優重疊 = 置信區間重疊(帶區間[0].區間, 次優.區間)
      }
      const 原渲染 = col.render as 渲染函數
      return {
        ...col,
        // 數值列右對齊：同列數字小數點上下對齊，比左對齊好掃讀
        align: 'right',
        render: (value: unknown, record: 對比方案數據介面, index: number) => {
          const 内容 = 原渲染(value, record, index)
          return 可標緑 && 提取(record) === 最優 ? (
            <b style={{ color: 主題色.青瓷緑, fontWeight: 700 }}>
              {内容}
              {最優與次優重疊 && (
                <span
                  title="與次優的 95% 置信區間重疊，差異不顯着"
                  style={{ fontSize: 10, fontWeight: 400, marginInlineStart: 2 }}
                >
                  †
                </span>
              )}
            </b>
          ) : (
            内容
          )
        },
      }
    })
  }

  // 根據當前選擇動態生成列定義
  const 當前列定義 = useMemo(() => {
    const 原始列: TableColumnsType<對比方案數據介面> = (() => {
      switch (當前分析類型) {
        case '靜態重碼':
          return 獲取靜態重碼字數列()
        case '靜態選重個數':
          return 獲取靜態選重個數列()
        case '頻率降序動態選重':
          return 建立動態重碼率列(動態重碼率配置)
        case '原始碼表動態選重':
          return 建立動態重碼率列(動態重碼率原序配置)
        case '當量與效率':
          return 獲取當量與效率列(當前字頻來源)
        case '字根手感':
          return 獲取字根手感列(當前字頻來源)
        case '整句測評':
          return 獲取整句測評列()
        default:
          return 獲取靜態重碼字數列()
      }
    })()
    return 高亮最優列(原始列)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 刷新計數是手動刷新觸發器，effect 體内不直接讀取但必須以其變化重新執行
  }, [當前分析類型, 當前字頻來源, 對比方案列表, 手機])

  const 分析類型標題 = 分析類型全名[當前分析類型]
  const 需字頻來源 = 當前分析類型 === '當量與效率' || 當前分析類型 === '字根手感'
  /** 整句測評：檢查内置靜態摘要與實時結果是否混排，並提取溯源信息 */
  const 整句摘要列表 = useMemo(
    () => 對比方案列表.map(r => r.整句測評).filter((s): s is 整句測評摘要介面 => !!s),
    [對比方案列表]
  )
  const 整句口徑混排 =
    當前分析類型 === '整句測評' &&
    整句摘要列表.some(s => s.算法版本 === 當前算法版本) &&
    整句摘要列表.some(s => s.算法版本 !== 當前算法版本)
  const 整句語料哈希 = [...new Set(整句摘要列表.map(s => s.語料?.哈希).filter(Boolean))]
  const 整句更新時間 = 整句摘要列表
    .map(s => s.更新時間)
    .filter((v): v is string => !!v)
    .sort()
  const 最早更新 = 整句更新時間.at(0)
  const 最晚更新 = 整句更新時間.at(-1)
  /** 當量與效率的 10 個數值列短小，按固定列寬排；其餘分析是寬表，交由内容撑開 */
  const 窄表 = 當前分析類型 === '當量與效率'
  /** 窄表的最小内容寬：方案名列 + 每個數值列的下限（「一級簡碼當量」六字約 106px，取 118），不足時由外層橫向滚動 */
  const 窄表最小寬 = (手機 ? 112 : 260) + (當量配置.length + N值配置.length) * 118

  return (
    <頁面容器>
      <div>
        <Space align="center" size={10} wrap>
          <Title level={4} style={{ margin: 0 }}>
            方案對比
          </Title>
          {當前方案?.元數據?.方案名 && <Tag bordered={false}>當前：{當前方案.元數據.方案名}</Tag>}
        </Space>
        <Paragraph type="secondary" style={{ margin: '6px 0 0' }}>
          把多個方案擺在同一張表裏比：重碼、選重、當量與效率、字根手感與整句測評。
          每列最優值已標緑（多數指標越低越好，句準率等越高越好）。
        </Paragraph>
      </div>

      {/* 工具列：上面選分析類型與字頻來源，右邊是方案選擇與刷新 */}
      <Card size="small" styles={{ body: { padding: '12px 16px' } }}>
        <工具列>
          <工具列設定>
            <分析類型桌面控件>
              <Text type="secondary">分析</Text>
              <Segmented
                options={分析類型選項}
                value={當前分析類型}
                onChange={value => 設置當前分析類型(value as 分析型别)}
              />
            </分析類型桌面控件>
            {/* 手机端：5 個分析類型两列排開，全部可见 */}
            <分析類型手機容器>
              {分析類型選項.map(選項 => (
                <分析類型手機按鈕
                  key={選項.value}
                  type="button"
                  $選中={當前分析類型 === 選項.value}
                  onClick={() => 設置當前分析類型(選項.value as 分析型别)}
                >
                  {選項.label}
                </分析類型手機按鈕>
              ))}
            </分析類型手機容器>

            {需字頻來源 && (
              <工具列行>
                <Text type="secondary">字頻來源</Text>
                <横滑容器>
                  <Segmented
                    size="small"
                    options={字頻來源選項}
                    value={當前字頻來源}
                    onChange={value => 設置當前字頻來源(value as 字頻來源型别)}
                  />
                </横滑容器>
              </工具列行>
            )}
          </工具列設定>

          <Space size={10} wrap>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={打開選擇彈窗}
              disabled={載入進度 !== null}
            >
              選擇對比方案
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={刷新對比數據}
              loading={載入進度 !== null}
              disabled={載入進度 !== null}
            >
              刷新
            </Button>
          </Space>
        </工具列>
      </Card>

      {/* 對比表格。下載時蓋住表格，已有數字留在下面，避免卸掉再閃回來 */}
      <Card
        size="small"
        title={分析類型標題}
        extra={
          <卡片補充>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {對比方案列表.length > 0
                ? `已選 ${對比方案列表.length} 個方案 · 每列最優值標緑`
                : '尚未選擇方案'}
            </Text>
          </卡片補充>
        }
        styles={{ body: { padding: '4px 12px 12px' } }}
      >
        {整句口徑混排 && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 10 }}
            title="整句測評口徑混排：内置方案摘要早於當前算法版本"
            description={
              <>
                内置方案的整句摘要是預先算好的靜態檔（無算法版本或早於 v{當前算法版本}），
                與當前方案在瀏覽器實時計算的結果不同口徑；同表排序請以「嚴格句準率」與 95% CI
                爲準，需要嚴格對齊時在整句測評頁重跑該方案。
              </>
            }
          />
        )}
        <div
          style={{
            position: 'relative',
            minHeight: 載入進度 ? 220 : undefined,
            /* 窄表（當量與效率 10 個數值列）交給 Table 自身橫向滚動：scroll.x 給具體像素，
               方案名列定死寬度並 fixed 在左，屏幕上只露三列時也知道看的是哪個方案。 */
          }}
        >
          <Table
            bordered
            columns={當前列定義}
            dataSource={對比方案列表}
            rowKey="唯一鍵"
            pagination={false}
            // 只保留「升序 → 降序」两态循环，去掉第三态「取消排序」：
            // antd 依 sortDirections[目前索引 + 1] 切换；末尾再补一個 ascend 讓 descend 後回到 ascend，永不落在 undefined。
            sortDirections={['ascend', 'descend', 'ascend']}
            scroll={窄表 ? { x: 窄表最小寬, y: 560 } : { x: 'max-content', y: 560 }}
            locale={{ emptyText: '尚未選擇對比方案，請點「選擇對比方案」開始' }}
          />
          {載入進度 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 主題色.載入遮罩,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 16,
                  color: 主題色.正文,
                }}
              >
                <Spin size="large" />
                <div>
                  正在載入對比方案（{載入進度.當前}/{載入進度.總數}）{載入進度.名稱}
                </div>
              </div>
            </div>
          )}
        </div>
        {當前分析類型 === '字根手感' && (
          <Paragraph type="secondary" style={{ margin: '10px 0 0', fontSize: 12 }}>
            按字頻加權；大跨／小跨／干擾／錯手四類可重疊，所以四列之和可能大於「差手感占比」。
            同一字頻來源内並排比較，字頻來源可在上方切換。
          </Paragraph>
        )}
        {當前分析類型 === '整句測評' && (
          <Paragraph type="secondary" style={{ margin: '10px 0 0', fontSize: 12 }}>
            整句測評固定用 nova-eval 全量語料與内置模型跑；「-」表示該方案尚無整句摘要。
            所有列均越高越好，高向列首點即降序。「可編碼句準率」剔除缺字句，「嚴格句準率」把缺字句計失敗
            （由摘要自帶的句數與缺字句數補算，對齊 nova-eval.score）；句準率附 Wilson 95% CI，
            緑色最優值帶 † 表示與次優 CI 重疊、差異不顯着。「提前上屏·準確率」須與「覆蓋率」並看，
            覆蓋過低時 100% 不代表上屏能力。内置歷史摘要的「搜索誤差·救回率」全爲 0% （復算句數非
            0、寬束未救回，且全列同值不標緑），需重跑内置方案後才有區分度；
            當前引擎的實時搜索誤差見整句測評頁「詳細分析」。
            {整句語料哈希.length > 0 && (
              <>
                {' '}
                語料哈希 {整句語料哈希.map(h => h.slice(0, 8)).join('、')}
                {最早更新 &&
                  ` · 摘要更新 ${最早更新.slice(0, 10)}${
                    最晚更新 && 最晚更新 !== 最早更新 ? `～${最晚更新.slice(0, 10)}` : ''
                  }`}
              </>
            )}
          </Paragraph>
        )}
      </Card>

      {/* 選擇方案彈窗 */}
      <Modal
        title="選擇對比方案"
        open={顯示選擇彈窗}
        onCancel={() => 設置顯示選擇彈窗(false)}
        onOk={確認選擇方案}
        width="min(600px, 92vw)"
      >
        <Space orientation="vertical" style={{ width: '100%' }}>
          {/* 本地方案區塊（有本地方案時顯示） */}
          {本地方案列表.length > 0 && (
            <div>
              <div style={{ fontWeight: 600, marginBottom: 8, color: 主題色.青瓷緑 }}>本地方案</div>
              <Space>
                <Checkbox
                  checked={臨時已選本地方案標識符列表.length === 本地方案列表.length}
                  indeterminate={
                    臨時已選本地方案標識符列表.length > 0 &&
                    臨時已選本地方案標識符列表.length < 本地方案列表.length
                  }
                  onChange={e => {
                    if (e.target.checked) {
                      設置臨時已選本地方案標識符列表(本地方案列表.map(s => s.元數據.標識符))
                    } else {
                      設置臨時已選本地方案標識符列表([])
                    }
                  }}
                >
                  全選
                </Checkbox>
                <span style={{ color: 主題色.次要文字 }}>
                  已選 {臨時已選本地方案標識符列表.length} / {本地方案列表.length}
                </span>
              </Space>
              <div style={{ maxHeight: 200, overflow: 'auto', marginTop: 8 }}>
                <Space orientation="vertical" style={{ width: '100%' }}>
                  {本地方案列表.map(方案 => {
                    const 標識符 = 方案.元數據.標識符
                    return (
                      <Checkbox
                        key={標識符}
                        checked={臨時已選本地方案標識符列表.includes(標識符)}
                        onChange={e => {
                          if (e.target.checked) {
                            設置臨時已選本地方案標識符列表([...臨時已選本地方案標識符列表, 標識符])
                          } else {
                            設置臨時已選本地方案標識符列表(
                              臨時已選本地方案標識符列表.filter(id => id !== 標識符)
                            )
                          }
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 500 }}>
                            {方案.元數據.方案名}
                            {標識符 === 當前本地方案標識符 && (
                              <span style={{ color: 主題色.青瓷緑, marginLeft: 6, fontSize: 12 }}>
                                （當前）
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 12, color: 主題色.次要文字 }}>
                            更新於 {new Date(方案.元數據.更新時間).toLocaleString('zh-CN')}
                          </div>
                        </div>
                      </Checkbox>
                    )
                  })}
                </Space>
              </div>
            </div>
          )}

          {/* 内置方案區塊 */}
          <div>
            {本地方案列表.length > 0 && (
              <div style={{ fontWeight: 600, marginBottom: 8, marginTop: 8 }}>内置方案</div>
            )}
            <Input
              allowClear
              placeholder="搜索内置方案"
              value={臨時搜索詞}
              onChange={e => 設置臨時搜索詞(e.target.value)}
              style={{ marginBottom: 8 }}
            />
            <Space>
              <Checkbox
                checked={過濾鍵名.length > 0 && 過濾已選數 === 過濾鍵名.length}
                indeterminate={過濾已選數 > 0 && 過濾已選數 < 過濾鍵名.length}
                disabled={過濾鍵名.length === 0}
                onChange={e => 處理全選(e.target.checked)}
              >
                全選
              </Checkbox>
              <span style={{ color: 主題色.次要文字 }}>
                已選 {過濾已選數} / {過濾鍵名.length}
              </span>
            </Space>
            <div style={{ maxHeight: 400, overflow: 'auto', marginTop: 8 }}>
              <Space orientation="vertical" style={{ width: '100%' }}>
                {過濾後内置方案.map(scheme => (
                  <Checkbox
                    key={scheme.key}
                    checked={臨時已選方案鍵名列表.includes(scheme.key)}
                    onChange={e => 處理方案選擇(scheme.key, e.target.checked)}
                  >
                    <div>
                      <div style={{ fontWeight: 500 }}>{scheme.name}</div>
                      <div style={{ fontSize: 12, color: 主題色.次要文字 }}>
                        {scheme.description}
                      </div>
                    </div>
                  </Checkbox>
                ))}
                {過濾後内置方案.length === 0 && (
                  <div style={{ color: 主題色.次要文字 }}>没有匹配的方案</div>
                )}
              </Space>
            </div>
          </div>
        </Space>
      </Modal>
    </頁面容器>
  )
}

export default ComparisonPage
