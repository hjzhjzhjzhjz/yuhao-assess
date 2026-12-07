import {
  CloudDownloadOutlined,
  DownloadOutlined,
  ReloadOutlined,
  StopOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import {
  Alert,
  Button,
  Card,
  Divider,
  Grid,
  Modal,
  message,
  Progress,
  Segmented,
  Select,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
  Upload,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useAtom } from 'jotai'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import styled from 'styled-components'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import { 當量表原子狀態 } from '@/atoms/equivTable'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 連擊分析面板 } from '@/components/BigramAnalysisPanel'
import { 字根手感面板 } from '@/components/FingeringDiagnosisPanel'
import { useIsStuck } from '@/hooks/useIsStuck'
import type { 語料元數據 } from '@/services/corpusMeta'
import { 計算語料元數據, 語料元數據摘要 } from '@/services/corpusMeta'
import { 切分上傳語料, 語料統計摘要 } from '@/services/corpusPipeline'
import { 標註語料摘要, 解析標註語料 } from '@/services/corpusTsv'
import { 當量表服務實例 } from '@/services/equivTableService'
import {
  NOVA_EVAL出處,
  nova摘要,
  取領域許可,
  抓取nova評測集,
  許可等級文案,
} from '@/services/novaEvalCorpus'
import type { 逐句差異 } from '@/services/sentenceCompareService'
import { 對比逐句 } from '@/services/sentenceCompareService'
import type {
  分領域項,
  句準結果,
  整句引擎,
  逐句明細,
  逐鍵延遲結果,
} from '@/services/sentenceEngine'
import { 加載内置整句模型, 建立整句引擎, 評估句準率, 評估逐鍵延遲 } from '@/services/sentenceEngine'
import type { 整句指標介面, 整句測評結果介面 } from '@/services/sentenceEvaluationService'
import { 解析句子文本, 計算整句測評 } from '@/services/sentenceEvaluationService'
import { 下載文本文件, 生成首選結果文件 } from '@/services/sentenceExportService'
import type { 處理後的碼表結果介面 } from '@/types'
import { 默認選重鍵表 } from '@/types/scheme'
import { dataLoaders } from '@/utils/data-loader'
import { 公開路徑 } from '@/utils/publicPath'

const { Title, Paragraph, Text } = Typography

/* 内容區（MainLayout 的 ContentInner）已自帶 24px 内邊距與 1400px 限寬，
   這裏不再加一層 padding / max-width，否則表格白白少 48px 可用寬度。 */
const 頁面容器 = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`

/* 指標卡不再按 24 栅格切 8 格（7 張卡必剩一個空位），改用自適應網格鋪滿一行 */
const 指標格 = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(146px, 1fr));
  gap: 12px;
`

const 區塊題 = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 10px;
`

const 工具列 = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
`

/* 分組用的豎線：窄屏換行後會孤零零掛在行尾，乾脆隱藏 */
const 工具列分隔 = styled(Divider)`
  && {
    margin: 0;
  }

  @media (max-width: 768px) {
    display: none;
  }
`

/* 工具列吸附在内容區頂上。進度條與「停止」原本只在第一屏，滚下去看結果就
   兩樣都丢了，五萬句要跑一分多鐘時尤其難受。吸頂後下方 16px 的容器間距會
   露出滚過來的卡片，用同色陰影把那一段盖住（不改布局，只填背景），吸附
   狀態下再壓一條細線區分層級。
   手機上工具列換行後有 180px 高，平時吸着太擋視線：只在測評中才吸——
   那時候人確實需要進度與「停止」。 */
const 吸頂列 = styled.div<{ $可吸頂: boolean; $吸頂: boolean }>`
  position: ${p => (p.$可吸頂 ? 'sticky' : 'static')};
  top: 0;
  z-index: 30;
  background: #fffdf8;

  ${p => p.$吸頂 && 'box-shadow: 0 16px 0 0 #fffdf8, 0 1px 0 0 rgba(28, 43, 45, 0.08);'}
`

const 統計項 = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`

const 統計值 = styled.span`
  font-size: 18px;
  font-weight: 600;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
`

/* 簡碼相對全碼的增減着色：省＝青瓷緑（與方案對比頁「最優值」同色），費＝赭紅 */
const 強調色 = {
  省: '#2a9d8f',
  費: '#c0392b',
} as const

const 句數選項 = [
  { value: 500, label: '500 句' },
  { value: 1000, label: '1000 句' },
  { value: 2000, label: '2000 句' },
  { value: 5000, label: '5000 句（不重疊上限）' },
  { value: 10000, label: '10000 句（含訓練）' },
  { value: 20000, label: '20000 句（含訓練）' },
  { value: 50000, label: '全部 5 萬句（含訓練）' },
]

/** 一輪測評用的參數快照：與當前值比對，就知道擺着的結果是不是舊參數算的 */
interface 測評參數 {
  碼表: unknown
  句數: number
  語料: string[] | null
}

/** 指標卡配置：標題、取值、説明、精度；取值返回 null 時該卡不顯示 */
interface 指標卡配置 {
  名稱: string
  取值: (指標: 整句指標介面, 句準: 句準結果 | null) => number | null
  説明: string
  後綴?: string
  精度?: number
}

/* 概覽只擺三張「不看會誤解」的卡。原本七張裏有六項（每字碼長、零選重句、
   鍵均當量、同指連擊……）在緊接着的「全碼 / 簡碼對比」表裏都有一模一樣的行，
   同一頁顯示兩遍只是把頁面拉長一屏。同指連擊在「連擊分析」頁簽裏還有更細的
   口徑（SFB / HSB / 同指跨排），更没必要在概覽重複。 */
const 指標卡配置表: 指標卡配置[] = [
  {
    名稱: '句準率',
    取值: (_, 句準) => 句準?.首準率 ?? null,
    説明: '全碼鍵流解碼排第一的比例',
    後綴: '%',
    精度: 2,
  },
  { 名稱: '每字按鍵', 取值: 指標 => 指標.每字按鍵, 説明: '含上屏與選重鍵', 精度: 3 },
  {
    名稱: '選重率',
    取值: 指標 => 指標.選重率,
    説明: '需按選重鍵的單元佔比',
    後綴: '%',
    精度: 2,
  },
]

/* 全碼／簡碼對比用縱表：一行一個指標。之前是 10 列 × 2 行的橫表，
   手機要橫滚、簡碼行的句準列永遠是「-」，還看不出簡碼到底省了多少。 */
interface 對比指標配置 {
  名稱: string
  取值: (指標: 整句指標介面) => number
  格式: (值: number) => string
}

// 這幾項都是越低越好，故「簡碼 vs 全碼」一律按降幅判斷優劣
const 對比指標配置表: 對比指標配置[] = [
  { 名稱: '每字按鍵', 取值: 指標 => 指標.每字按鍵, 格式: 值 => 值.toFixed(3) },
  { 名稱: '每字碼長', 取值: 指標 => 指標.每字碼長, 格式: 值 => 值.toFixed(2) },
  { 名稱: '每句按鍵', 取值: 指標 => 指標.每句按鍵, 格式: 值 => 值.toFixed(1) },
  { 名稱: '選重率', 取值: 指標 => 指標.選重率, 格式: 值 => `${值.toFixed(2)}%` },
  { 名稱: '零選重句', 取值: 指標 => 指標.零選重句佔比, 格式: 值 => `${值.toFixed(1)}%` },
  { 名稱: '鍵均當量', 取值: 指標 => 指標.鍵均當量, 格式: 值 => 值.toFixed(3) },
  { 名稱: '同指連擊', 取值: 指標 => 指標.同指率, 格式: 值 => `${值.toFixed(2)}%` },
]

interface 對比行 {
  名稱: string
  格式: (值: number) => string
  全碼值: number
  簡碼值: number
}

/* 簡碼換成全碼的幅度：負數即簡碼更省，用青瓷緑；正數變差，用赭紅。
   桌面寫「省 / 多」，手機列寬不够，「省 108.8%」會被拆成兩三行，
   故窄屏只留帶符號的數字（−108.8% / +2.6%）。 */
const 變化單元: React.FC<{ 全碼值: number; 簡碼值: number; 手機: boolean }> = ({
  全碼值,
  簡碼值,
  手機,
}) => {
  if (!Number.isFinite(全碼值) || !Number.isFinite(簡碼值)) return <Text type="secondary">—</Text>
  // 全碼爲 0 時百分比没法算；若簡碼也是 0，那就是「都没發生」，算持平
  if (全碼值 === 0) {
    return <Text type="secondary">{簡碼值 === 0 ? '持平' : '—'}</Text>
  }
  const 幅度 = ((簡碼值 - 全碼值) / 全碼值) * 100
  if (Math.abs(幅度) < 0.05) return <Text type="secondary">持平</Text>
  const 更省 = 幅度 < 0
  return (
    <span
      style={{
        color: 更省 ? 強調色.省 : 強調色.費,
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
      }}
    >
      {手機 ? (更省 ? '−' : '+') : 更省 ? '省 ' : '多 '}
      {Math.abs(幅度).toFixed(1)}%
    </span>
  )
}

const 建立對比列 = (手機: boolean): ColumnsType<對比行> => [
  { title: '指標', dataIndex: '名稱', width: 手機 ? '34%' : '36%' },
  {
    title: '全碼',
    align: 'right',
    width: 手機 ? '20%' : '21%',
    render: (_, 行) => 行.格式(行.全碼值),
  },
  {
    title: '簡碼',
    align: 'right',
    width: 手機 ? '20%' : '21%',
    render: (_, 行) => (
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{行.格式(行.簡碼值)}</span>
    ),
  },
  {
    title: '變化',
    align: 'right',
    width: 手機 ? '26%' : '22%',
    render: (_, 行) => <變化單元 全碼值={行.全碼值} 簡碼值={行.簡碼值} 手機={手機} />,
  },
]

/** 分領域表：領域名較長，置信區間放在句準率下面一行，不另開一列 */
const 建立分領域列 = (手機: boolean, 顯示許可: boolean): ColumnsType<分領域項> => [
  { title: '領域', dataIndex: '名稱', width: 手機 ? 112 : 220, ellipsis: true },
  {
    title: '句數',
    dataIndex: '句數',
    width: 手機 ? 64 : 92,
    align: 'right',
    render: (值: number) => 值.toLocaleString(),
  },
  {
    title: '句準率',
    dataIndex: '句準率',
    width: 手機 ? 104 : 150,
    align: 'right',
    render: (值: number, 行: 分領域項) => (
      <div>
        <div>{值.toFixed(2)}%</div>
        <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
          {行.置信區間[0].toFixed(1)}–{行.置信區間[1].toFixed(1)}%
        </Text>
      </div>
    ),
  },
  {
    title: '字準率',
    dataIndex: '字準率',
    align: 'right',
    render: (值: number) => `${值.toFixed(3)}%`,
  },
  /* 許可列只在語料來自 nova-eval 時出現：那一批句子各有各的來源許可，
     得讓使用者一眼看出哪些領域「僅限研究」或「許可未知」，别拿去商用了 */
  ...(顯示許可
    ? [
        {
          title: '許可',
          dataIndex: '名稱',
          width: 手機 ? 84 : 130,
          render: (名: string) => {
            const 等級 = 取領域許可(名).等級
            return (
              <Tag
                color={
                  等級 === '寬鬆'
                    ? 'green'
                    : 等級 === '僅限研究'
                      ? 'orange'
                      : 等級 === '上傳者標注'
                        ? 'gold'
                        : 'default'
                }
                style={{ margin: 0, fontSize: 11 }}
              >
                {許可等級文案[等級]}
              </Tag>
            )
          },
        } satisfies ColumnsType<分領域項>[number],
      ]
    : []),
]

/** 句準率卡裏的緊凑數字條：標題在上、數值在下，比一段長文字好掃讀 */
const 數字條: React.FC<{ 名稱: string; 值: string; 副?: string }> = ({ 名稱, 值, 副 }) => (
  <統計項>
    <Text type="secondary" style={{ fontSize: 12 }}>
      {名稱}
    </Text>
    <統計值>{值}</統計值>
    {副 && (
      <Text type="secondary" style={{ fontSize: 11, lineHeight: 1.3 }}>
        {副}
      </Text>
    )}
  </統計項>
)

/* 進度條自己管自己的狀態：解碼時每隔一百多毫秒刷一次，
   若把它掛在頁面 state 上，每刷一次都要重排整頁的指標卡與兩張表，
   光重排就够把主線程喫滿。 */
const 解碼進度: React.FC<{ 設置器: React.RefObject<進度寫入 | null> }> = ({ 設置器 }) => {
  const [百分, 設百分] = useState(0)
  const [標籤, 設標籤] = useState('整句解碼')
  useEffect(() => {
    設置器.current = (值, 名) => {
      設百分(值)
      if (名) 設標籤(名)
    }
    return () => {
      設置器.current = null
    }
  }, [設置器])

  return (
    <Space size={8}>
      <Text type="secondary">{百分 > 0 ? `${標籤} ${百分}%` : '統計按鍵…'}</Text>
      <Progress percent={百分} size="small" showInfo={false} style={{ width: 120, margin: 0 }} />
    </Space>
  )
}

type 視圖鍵 = '概覽' | '連擊' | '手感' | '對比'
type 指標口徑 = '簡碼' | '全碼'
/** 進度條的寫入口：百分 + 可選的階段名（整句解碼 / 按鍵延遲） */
type 進度寫入 = (百分: number, 階段?: string) => void

/** 逐句對比的基線：只留對比要用的東西（逐句明細 + 標籤），不存整份句準結果 */
interface 對比基線 {
  標籤: string
  逐句: Map<string, 逐句明細>
  句數: number
  首準率: number
}

const 基線鍵 = 'yuhao-assess:整句逐句基線'
/** 超過這個字數就不寫 sessionStorage（五萬句的明細會頂爆配額） */
const 基線字數上限 = 2_000_000

function 存基線(基線: 對比基線 | null): boolean {
  try {
    if (!基線) {
      sessionStorage.removeItem(基線鍵)
      return true
    }
    const 文本 = JSON.stringify({ ...基線, 逐句: [...基線.逐句.entries()] })
    if (文本.length > 基線字數上限) return false
    sessionStorage.setItem(基線鍵, 文本)
    return true
  } catch {
    return false
  }
}

function 讀基線(): 對比基線 | null {
  try {
    const 文本 = sessionStorage.getItem(基線鍵)
    if (!文本) return null
    const 資料 = JSON.parse(文本) as {
      標籤: string
      逐句: [string, 逐句明細][]
      句數: number
      首準率: number
    }
    if (!Array.isArray(資料.逐句)) return null
    return {
      標籤: 資料.標籤,
      逐句: new Map(資料.逐句),
      句數: 資料.句數,
      首準率: 資料.首準率,
    }
  } catch {
    return null
  }
}

const 整句測評頁: React.FC = () => {
  const [碼表數據] = useAtom(碼表原子狀態)
  const [當前方案] = useAtom(當前方案原子狀態)
  const [當量表] = useAtom(當量表原子狀態)

  const 處理後碼表 = 碼表數據 as 處理後的碼表結果介面 | null

  const [内置句庫, 設置内置句庫] = useState<string[] | null>(null)
  const [語料載入中, 設置語料載入中] = useState(false)
  const [語料錯誤, 設置語料錯誤] = useState<string | null>(null)
  const [上傳句庫, 設置上傳句庫] = useState<string[] | null>(null)
  const [上傳檔名, 設置上傳檔名] = useState('')
  /* 上傳的是帶表頭的 TSV 時才有：與 上傳句庫 同序同長 */
  const [上傳領域, 設置上傳領域] = useState<string[] | null>(null)
  const [上傳編號, 設置上傳編號] = useState<string[] | null>(null)
  /* 語料來自 nova-eval 公開集時爲 true：頁面要顯示出處與各領域的許可狀態 */
  const [是nova語料, 設置是nova語料] = useState(false)
  const [nova抓取中, 設置nova抓取中] = useState(false)
  const [句數, 設置句數] = useState(1000)
  const [結果, 設置結果] = useState<整句測評結果介面 | null>(null)
  const [句準, 設置句準] = useState<句準結果 | null>(null)
  const [逐鍵延遲, 設置逐鍵延遲] = useState<逐鍵延遲結果 | null>(null)
  /* 進度條的寫入口由子組件註册，頁面本身不再跟着每次進度更新重排 */
  const 進度設置器 = useRef<進度寫入 | null>(null)
  const 上次進度時間 = useRef(0)
  const [計算中, 設置計算中] = useState(false)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [句準錯誤, 設置句準錯誤] = useState<string | null>(null)
  const [視圖, 設置視圖] = useState<視圖鍵>('概覽')
  const [指標口徑, 設置指標口徑] = useState<指標口徑>('簡碼')
  const [缺字展開, 設置缺字展開] = useState(false)
  /* 逐句對比的基線：把某一輪結果釘住，之後換方案／改參數重測就能逐句看差在哪。
     放 sessionStorage：换方案要回首页重新載碼表，那是整頁跳轉，記憶體裏的 state 會丢。 */
  const [基線, 設置基線] = useState<對比基線 | null>(() => 讀基線())
  /* 當量表没拿到（網絡／路徑問題）：當量相關指標會是 0，得在頁面上説清楚，
     否則用户看到的是一排 0.000，以爲是算錯了 */
  const [當量缺失, 設置當量缺失] = useState(false)
  /* 上一輪測評用的是什麽參數：換了碼表／句數／語料但没重測時，結果是舊的 */
  const [上次測評參數, 設置上次測評參數] = useState<測評參數 | null>(null)
  /* 進頁只自動跑一次（默認 1000 句，成本可控）；之後改參數一律等用户按按鈕，
     免得選到「全部五萬句」的一瞬間就自己跑起來 */
  const 已自動測評 = useRef(false)

  // 進頁加載内置語料（2.7MB，懶加載，不進首屏）
  useEffect(() => {
    let 已取消 = false
    const 加載 = async () => {
      設置語料載入中(true)
      try {
        const 響應 = await fetch(公開路徑('/data/sentences-zh-50k.txt'))
        if (!響應.ok) throw new Error(`HTTP ${響應.status}`)
        const 文本 = await 響應.text()
        if (已取消) return
        設置内置句庫(解析句子文本(文本))
      } catch (e) {
        if (!已取消) 設置語料錯誤(e instanceof Error ? e.message : '語料加載失敗')
      } finally {
        if (!已取消) 設置語料載入中(false)
      }
    }
    加載()
    return () => {
      已取消 = true
    }
  }, [])

  /* 當量表不再靠 atom 傳遞：`<Provider>` 下服務寫入的 store 與 useAtom 讀的不是同一個
     （實測：服務加載成功 2,116 個鍵對，本頁讀到的仍是空表，於是「鍵均當量」一直是 0）。
     改成測評時直接取返回值，跟「速度當量」頁一致。 */

  const 當前語料 = 上傳句庫 ?? 内置句庫
  const 語料來源名 = 上傳句庫 ? `上傳：${上傳檔名 || '句子文件'}` : '内置 Hime 五萬句'

  const 待測句子 = useMemo(() => {
    if (!當前語料) return []
    return 當前語料.slice(0, 句數)
  }, [當前語料, 句數])

  /* 領域標籤必須和 待測句子 逐句對齊：兩邊都按同一個句數切，索引才一一對應 */
  const 待測領域 = useMemo(() => {
    if (!上傳領域) return null
    return 上傳領域.slice(0, 待測句子.length)
  }, [上傳領域, 待測句子.length])

  const 語料元數據 = useMemo<語料元數據 | null>(
    () => (當前語料 ? 計算語料元數據(當前語料, 上傳領域) : null),
    [當前語料, 上傳領域]
  )

  /* 上傳語料的句數不一定在固定檔位裏（nova-eval 是 5,736 句）：補一個「全部」檔，
     否則用户只能選到 5,000，剩下 736 句永遠測不到 */
  const 句數選項列表 = useMemo(() => {
    const 總 = 當前語料?.length ?? 0
    if (!總 || 句數選項.some(項 => 項.value === 總)) return 句數選項
    return [
      ...句數選項.filter(項 => 項.value < 總),
      { value: 總, label: `全部 ${總.toLocaleString()} 句` },
    ]
  }, [當前語料])

  const 選重鍵表 = 當前方案?.方案參數?.選重鍵表 ?? 默認選重鍵表

  /* 一次測評可能跑幾秒：用户在途中改句數、換語料時，舊的那輪必須作廢，
     否則兩輪的進度條與結果會互相覆蓋（舊的晚回來就把新的蓋掉）。
     每次啓動 +1，異步回來的每一處都先比對序號。 */
  const 運行序號 = useRef(0)
  /* 用户按「停止」時置真：解碼器每批問一次，命中就把已算完的部分交回來 */
  const 中止標記 = useRef(false)
  /* 引擎（詞圖）建一次要幾百毫秒，句數/語料變化時碼表没變就複用 */
  const 引擎緩存 = useRef<{ 碼表: unknown; 引擎: 整句引擎 } | null>(null)

  const 執行測評 = useCallback(async () => {
    if (!處理後碼表) {
      設置錯誤信息('請先上傳碼表（「碼表處理」頁），整句測評要靠它計算每字按鍵')
      return
    }
    if (待測句子.length === 0) {
      設置錯誤信息('語料尚未就緒')
      return
    }

    const 序號 = ++運行序號.current
    中止標記.current = false
    設置計算中(true)
    設置錯誤信息(null)
    設置句準錯誤(null)
    設置句準(null)
    設置逐鍵延遲(null)
    上次進度時間.current = 0
    設置缺字展開(false)

    try {
      /* 當量表：服務内部有緩存，重複調用不會重新下載；拿不到就跳過當量，不擋測評 */
      let 有效當量表 = 當量表
      if (Object.keys(有效當量表).length === 0) {
        有效當量表 = await 當量表服務實例.加載當量表().catch((): Record<string, number> => ({}))
      }
      const 可用當量表 = Object.keys(有效當量表).length > 0 ? 有效當量表 : undefined
      設置當量缺失(可用當量表 === undefined)

      // 一、按鍵／選重／當量（純統計，同步）
      const 測評結果 = 計算整句測評(處理後碼表, 待測句子, {
        當量表: 可用當量表,
        選重鍵表,
      })
      if (序號 !== 運行序號.current) return
      設置結果(測評結果)
      設置上次測評參數({ 碼表: 處理後碼表, 句數, 語料: 當前語料 })

      // 二、句準率：内置 HFNGMF 模型 + 詞圖 + beam 解碼，逐字全碼連打
      let 引擎 = 引擎緩存.current?.碼表 === 處理後碼表 ? 引擎緩存.current.引擎 : null
      if (!引擎) {
        const [模型, 字頻, 詞頻] = await Promise.all([
          加載内置整句模型(),
          dataLoaders
            .charAbsoluteFrequencyZhihu()
            .then(數據 => 數據 as Record<string, number>)
            .catch(() => undefined),
          dataLoaders
            .wordAbsoluteFrequencySC()
            .then(數據 => 數據 as Record<string, number>)
            .catch(() => undefined),
        ])
        引擎 = 建立整句引擎(模型, 處理後碼表, 字頻, 詞頻)
        引擎緩存.current = { 碼表: 處理後碼表, 引擎 }
      }
      if (序號 !== 運行序號.current) return

      const 句準結果 = await 評估句準率(引擎.解碼器, 處理後碼表, 待測句子, {
        上限: 句數,
        當量表: 可用當量表,
        詞圖: 引擎.詞圖,
        保留逐句: true,
        領域: 待測領域 ?? undefined,
        應中止: () => 中止標記.current,
        回調: (完成, 總) => {
          if (序號 !== 運行序號.current) return
          // 進度條刷太密只是白白重繪：一百二十毫秒一次，肉眼已經很順
          const 現時 = performance.now()
          if (完成 < 總 && 現時 - 上次進度時間.current < 120) return
          上次進度時間.current = 現時
          進度設置器.current?.(Math.round((完成 / Math.max(總, 1)) * 100), '整句解碼')
        },
      })
      if (序號 !== 運行序號.current) return
      // 一句都没算完就停了：不擺一張全是 0 的表，只説一句
      if (句準結果.已中止 && 句準結果.句數 === 0) {
        message.info('已停止測評，没有句子完成解碼')
        return
      }
      設置句準(句準結果)

      /* 三、逐鍵延遲：只取前 100 句，每個鍵位都從頭解一次全前綴。
         没有增量解碼接口，這是唯一能給出「按一鍵要等多久」的辦法；
         100 句約四千鍵，幾秒可完，所以不跟句數走。 */
      if (!句準結果.已中止) {
        上次進度時間.current = 0
        const 延遲結果 = await 評估逐鍵延遲(引擎.解碼器, 處理後碼表, 待測句子, {
          句數上限: 100,
          應中止: () => 中止標記.current,
          回調: (完成, 總) => {
            if (序號 !== 運行序號.current) return
            const 現時 = performance.now()
            if (完成 < 總 && 現時 - 上次進度時間.current < 120) return
            上次進度時間.current = 現時
            進度設置器.current?.(Math.round((完成 / Math.max(總, 1)) * 100), '按鍵延遲')
          },
        })
        if (序號 !== 運行序號.current) return
        設置逐鍵延遲(延遲結果)
      }
    } catch (e) {
      if (序號 !== 運行序號.current) return
      設置句準錯誤(e instanceof Error ? e.message : '句準率計算失敗')
    } finally {
      if (序號 === 運行序號.current) {
        設置計算中(false)
      }
    }
  }, [處理後碼表, 待測句子, 當量表, 選重鍵表, 句數, 當前語料, 待測領域])

  /* 只有第一次進頁自動跑一輪：碼表可能來自 IndexedDB 的異步恢復，
     所以等它和語料都到位才觸發。之後改句數、換語料只會把按鈕點亮成
     「參數已變更 · 重新測評」，不再偷偷開跑。 */
  useEffect(() => {
    if (已自動測評.current) return
    if (!處理後碼表 || 待測句子.length === 0) return
    已自動測評.current = true
    void 執行測評()
  }, [處理後碼表, 待測句子.length, 執行測評])

  /* 導出給外部打分器（如 nova-eval 的 nova_eval.score）：
     整份語料每一行都出一行，没測到或缺字的留空，由對方按空輸出計分 */
  const 導出首選 = useCallback(() => {
    if (!句準?.逐句 || !當前語料) return
    const 匯出 = 生成首選結果文件(當前語料, 句準.逐句, 上傳編號)
    const 方案名 = (當前方案?.元數據?.方案名 ?? '方案').replace(/[\\/:*?"<>|]/g, '_')
    下載文本文件(`${方案名}-整句首選-${匯出.總行數}句.tsv`, 匯出.文本)
    message.success(
      `已導出 ${匯出.總行數.toLocaleString()} 行` +
        (匯出.留空 > 0 ? `，其中 ${匯出.留空.toLocaleString()} 行留空（没測到或缺字）` : '') +
        (匯出.編號非數字 ? '；語料 id 不是純數字，已改用 1 起序號' : '')
    )
  }, [句準, 當前語料, 上傳編號, 當前方案])

  /* 抓取 nova-eval 公開評測集（5736 句 / 23 領域）。
     ⚠️ 數據**不入本站倉庫**——上游 LICENSE 的 MIT 只覆蓋代碼，data/ 各領域
     另有許可（3 組僅限研究、6 組許可未知），打包進來屬再分發。
     所以這裏執行時從上游 CDN 拉，頁面標明出處與許可狀態。 */
  const 抓取nova語料 = useCallback(async () => {
    if (nova抓取中) return
    設置nova抓取中(true)
    try {
      const 集 = await 抓取nova評測集()
      設置上傳句庫(集.句子)
      設置上傳領域(集.領域)
      設置上傳編號(集.編號)
      設置上傳檔名('nova-eval.tsv')
      設置是nova語料(true)
      設置句數(現 => Math.min(現, 集.句子.length))
      設置結果(null)
      設置句準(null)
      運行序號.current += 1
      設置計算中(false)
      message.success(`已載入 nova-eval 公開評測集：${nova摘要(集)}`)
    } catch (e) {
      message.error(
        `抓取 nova-eval 語料失敗：${e instanceof Error ? e.message : String(e)}。可改用「上傳句子」手动下載後上傳。`
      )
    } finally {
      設置nova抓取中(false)
    }
  }, [nova抓取中])

  const 屏幕 = Grid.useBreakpoint()
  const 手機 = 屏幕.md === false
  /* 滚到下面看結果時，工具列（進度 + 停止）要還够得着 */
  const 工具列容器 = useRef<HTMLDivElement | null>(null)
  const 工具列吸頂 = useIsStuck(工具列容器)
  const 工具列可吸頂 = !手機 || 計算中

  const 簡碼指標 = 結果?.簡碼
  const 當前指標 = 結果 ? (指標口徑 === '全碼' ? 結果.全碼 : 結果.簡碼) : null
  const 對比數據: 對比行[] = 結果
    ? 對比指標配置表.map(配置 => ({
        名稱: 配置.名稱,
        格式: 配置.格式,
        全碼值: 配置.取值(結果.全碼),
        簡碼值: 配置.取值(結果.簡碼),
      }))
    : []
  const 對比列 = useMemo(() => 建立對比列(手機), [手機])
  /* 當量表拿到了卻一個鍵對都没匹配上（碼表用的是當量表没收的鍵位）：
     這種情况整頁當量都是 0.000，必須説一句，别讓人以爲是算錯了 */
  const 當量未匹配 = !!結果 && 結果.全碼.當量鍵對數 + 結果.簡碼.當量鍵對數 === 0
  /* 擺着的結果是不是上一組參數算的：改了碼表／句數／語料但没重測時爲真 */
  const 參數已變更 =
    !!結果 &&
    上次測評參數 !== null &&
    (上次測評參數.碼表 !== 處理後碼表 ||
      上次測評參數.句數 !== 句數 ||
      上次測評參數.語料 !== 當前語料)

  const 概覽内容 = 簡碼指標 && 結果 && (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <div>
        <區塊題>
          <Space size={10} wrap>
            <Text strong>核心指標</Text>
            <Segmented
              size="small"
              value={指標口徑}
              onChange={值 => 設置指標口徑(值 as 指標口徑)}
              options={[
                { value: '簡碼', label: '簡碼' },
                { value: '全碼', label: '全碼' },
              ]}
            />
          </Space>
          <Text type="secondary" style={{ fontSize: 12 }}>
            句準率固定爲全碼鍵流口徑，不隨此處切換
          </Text>
        </區塊題>
        {(當量缺失 || 當量未匹配) && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            title={當量缺失 ? '當量表没有載入' : '當量表與碼表鍵位不匹配'}
            description={
              當量缺失
                ? '速度和當量相關的數值會顯示 0.000；按鍵、選重、句準率等指標不受影響。刷新頁面可重試。'
                : '本輪一個鍵對都没在當量表裏查到，故當量全是 0.000。當量表只有半形小寫鍵位（a–z、0–9 與 ; = [ ] , . / - _），若碼表用了其他鍵位，換成標準鍵位再測。'
            }
          />
        )}
        <指標格>
          {指標卡配置表.map(配置 => {
            const 值 = 配置.取值(當前指標 ?? 簡碼指標, 句準)
            if (值 === null) return null
            return (
              <Card key={配置.名稱} size="small">
                <Statistic title={配置.名稱} value={值} precision={配置.精度} suffix={配置.後綴} />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {配置.説明}
                </Text>
              </Card>
            )
          })}
        </指標格>
      </div>

      <Card size="small" title="全碼 / 簡碼 對比">
        {/* 不給 scroll：縱表 4 列，交給表格自動鋪滿容器，右側就不會留一片空白 */}
        <Table
          rowKey="名稱"
          size="small"
          bordered
          tableLayout="fixed"
          pagination={false}
          columns={對比列}
          dataSource={對比數據}
        />
        <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: 12 }}>
          參與統計 {簡碼指標.句數.toLocaleString()} 句 · 共 {簡碼指標.總字數.toLocaleString()} 字 ·
          缺字跳過 {結果.缺字句數.toLocaleString()} 句
          {結果.缺字例.length > 0 && `（例：${結果.缺字例[0]}）`}
          {結果.缺字例.length > 1 && (
            <Button
              type="link"
              size="small"
              style={{ padding: '0 4px' }}
              onClick={() => 設置缺字展開(true)}
            >
              查看全部 {結果.缺字例.length} 條
            </Button>
          )}
        </Paragraph>
        <Paragraph type="secondary" style={{ marginTop: 4, marginBottom: 0, fontSize: 12 }}>
          「變化」是簡碼相對全碼的增減幅度：減號（桌面寫「省」）即改善，加號（「多」）即變差。
          句準率只有全碼口徑，見下方句準率卡。
        </Paragraph>
      </Card>

      <Card size="small" title="句準率（整句逐字全碼連打）">
        {句準錯誤 && <Alert type="error" showIcon style={{ marginBottom: 12 }} title={句準錯誤} />}
        {!句準 && !句準錯誤 && (
          <Text type="secondary">
            {計算中 ? '整句解碼中…（句數越多越慢）' : '測評後在此顯示句準率與錯例'}
          </Text>
        )}
        {句準 && (
          <>
            {句準.已中止 && (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 12 }}
                title={`已停止測評 · 只完成 ${句準.句數.toLocaleString()} 句`}
                description="下列句準率與平均名次只包含已解碼的句子，分母與完整測評不同，不宜直接和歷史數據對比。"
              />
            )}
            {!上傳句庫 && 句數 > 5000 && (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 12 }}
                title="這段測評含模型的訓練語料，句準率會偏高"
                description={`内置語料前 5,000 句没有參與訓練，第 5,001–${句數.toLocaleString()} 句是模型的訓練資料。這段結果只用來看解碼速度，不要當準確率。`}
              />
            )}
            {/* 導出：格式同 nova-eval 的打分器（每行 id<TAB>首選），可交回去交叉驗證 */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                flexWrap: 'wrap',
                gap: 8,
                marginBottom: 10,
              }}
            >
              <Text type="secondary" style={{ fontSize: 12 }}>
                每行「id + TAB + 首選」，整份語料都導出；没測到或缺字的行留空
              </Text>
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={導出首選}
                disabled={!句準.逐句}
              >
                導出首選結果
              </Button>
            </div>
            {/* 用 flex 而非 Space：Space 是 inline-flex，後面的「没有錯例」文字會接在同一行 */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32, marginBottom: 14 }}>
              <數字條
                名稱="句準率"
                值={`${句準.首準率.toFixed(2)}%`}
                副={`95% CI ${句準.置信區間[0].toFixed(1)}–${句準.置信區間[1].toFixed(1)}%`}
              />
              <數字條
                名稱="字準率"
                值={`${句準.字準率.toFixed(3)}%`}
                副={`錯 ${句準.錯字數.toLocaleString()} / ${句準.字總數.toLocaleString()} 字`}
              />
              <數字條
                名稱="候選内平均名次"
                值={句準.候選内平均名次.toFixed(2)}
                副={
                  句準.候選外.句數 > 0
                    ? `候選外 ${句準.候選外.句數.toLocaleString()} 句（${句準.候選外.比例.toFixed(2)}%）`
                    : '没有句子掉出候選'
                }
              />
              <數字條 名稱="解碼句" 值={句準.句數.toLocaleString()} />
              <數字條 名稱="解碼缺字" 值={句準.缺字句.toLocaleString()} />
              <數字條
                名稱="均耗時"
                值={`${句準.耗時.均.toFixed(2)} ms`}
                副={`p95 ${句準.耗時.p95.toFixed(1)} · p99 ${句準.耗時.p99.toFixed(1)}`}
              />
            </div>
            {/* Top-k 累計命中：平均名次 1.8 可能是「八成第一、少数掉到第 3」，
                也可能是「一半第一、一半候選外」，兩者要修的地方完全不同 */}
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                flexWrap: 'wrap',
                gap: '4px 18px',
                marginTop: -4,
                marginBottom: 16,
              }}
            >
              <Text type="secondary" style={{ fontSize: 12 }}>
                名次分布
              </Text>
              {句準.名次分布.map(項 => (
                <span key={項.k} style={{ fontSize: 13 }}>
                  top{項.k} <strong>{項.比例.toFixed(2)}%</strong>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    （{項.句數.toLocaleString()} 句）
                  </Text>
                </span>
              ))}
              {句準.候選外.句數 > 0 && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  候選外 {句準.候選外.比例.toFixed(2)}%
                </Text>
              )}
            </div>
            {句準.錯字數 > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  flexWrap: 'wrap',
                  gap: '4px 14px',
                  marginTop: -4,
                  marginBottom: 16,
                }}
              >
                <Text type="secondary" style={{ fontSize: 12 }}>
                  錯字構成
                </Text>
                <Text style={{ fontSize: 13 }}>
                  替換 <strong>{句準.錯誤分解.替換.toLocaleString()}</strong>
                </Text>
                <Text style={{ fontSize: 13 }}>
                  删除·漏字 <strong>{句準.錯誤分解.删除.toLocaleString()}</strong>
                </Text>
                <Text style={{ fontSize: 13 }}>
                  插入·多字 <strong>{句準.錯誤分解.插入.toLocaleString()}</strong>
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  三者之和 = 錯字總數，漏字多字會讓後面整段錯位
                </Text>
              </div>
            )}
            {句準.逐字首選 && (
              <div style={{ marginBottom: 16 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    flexWrap: 'wrap',
                    gap: '4px 10px',
                    marginBottom: 10,
                  }}
                >
                  <Text strong style={{ fontSize: 13 }}>
                    逐字首選基線
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    每字敲完全碼直接上屏該碼首選，不經語言模型；與上方句準率的差額就是模型的作用
                  </Text>
                </div>
                <div
                  style={{
                    display: 手機 ? 'grid' : 'flex',
                    gridTemplateColumns: '1fr 1fr',
                    flexWrap: 'wrap',
                    gap: 手機 ? 18 : 32,
                  }}
                >
                  <數字條
                    名稱="首選句準率"
                    值={`${句準.逐字首選.句準率.toFixed(2)}%`}
                    副={`${句準.逐字首選.句數.toLocaleString()} 句`}
                  />
                  <數字條
                    名稱="首選字準率"
                    值={`${句準.逐字首選.字準率.toFixed(3)}%`}
                    副="逐字比對，同「綜合準確率」口徑"
                  />
                  <數字條
                    名稱="平均碼長"
                    值={句準.平均碼長.toFixed(2)}
                    副="鍵 / 字，不含選重與上屏鍵"
                  />
                </div>
              </div>
            )}
            {句準.句長分桶.length > 0 && (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    flexWrap: 'wrap',
                    gap: '4px 10px',
                    marginBottom: 10,
                  }}
                >
                  <Text strong style={{ fontSize: 13 }}>
                    按句長
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    長句一旦退化，整句平均會被短句掩蓋
                  </Text>
                </div>
                <Table
                  size="small"
                  rowKey="名稱"
                  dataSource={句準.句長分桶}
                  pagination={false}
                  tableLayout="fixed"
                  style={{ marginBottom: 14, width: 手機 ? '100%' : 460 }}
                  columns={[
                    { title: '句長', dataIndex: '名稱', width: 手機 ? 88 : 150 },
                    {
                      title: '句數',
                      dataIndex: '句數',
                      width: 手機 ? 68 : 100,
                      align: 'right',
                      render: (值: number) => 值.toLocaleString(),
                    },
                    {
                      title: '句準率',
                      dataIndex: '首準',
                      width: 手機 ? 78 : 104,
                      align: 'right',
                      render: (值: number, 行: { 句數: number }) =>
                        `${((值 / Math.max(行.句數, 1)) * 100).toFixed(2)}%`,
                    },
                    {
                      title: '字準率',
                      dataIndex: '字準率',
                      align: 'right',
                      render: (值: number) => `${值.toFixed(3)}%`,
                    },
                  ]}
                />
              </>
            )}
            {句準.分領域.length > 0 && (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    flexWrap: 'wrap',
                    gap: '4px 10px',
                    marginBottom: 10,
                  }}
                >
                  <Text strong style={{ fontSize: 13 }}>
                    按領域
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {句準.分領域.length} 個領域 · 句準率由低到高 · 宏平均{' '}
                    {句準.宏平均?.句準率.toFixed(2)}%（整體 {句準.首準率.toFixed(2)}%）
                  </Text>
                </div>
                <Table
                  size="small"
                  rowKey="名稱"
                  dataSource={句準.分領域}
                  pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }}
                  tableLayout="fixed"
                  style={{ marginBottom: 14 }}
                  columns={建立分領域列(手機, 是nova語料)}
                />
                <Paragraph
                  type="secondary"
                  style={{ marginTop: -6, marginBottom: 14, fontSize: 12 }}
                >
                  宏平均是各領域句準率的算術平均（{句準.宏平均?.句準率.toFixed(2)}%），整體{' '}
                  {句準.首準率.toFixed(2)}% 是按句數加權的；領域之間句數不等時兩者會拉開，
                  差距越大説明短板越集中在少數領域。單個領域句數少時置信區間很寬，看大趨勢即可。
                </Paragraph>
              </>
            )}
            {句準.當量對比 && (
              <div style={{ marginBottom: 16 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    flexWrap: 'wrap',
                    gap: '4px 10px',
                    marginBottom: 10,
                  }}
                >
                  <Text strong style={{ fontSize: 13 }}>
                    當量對比
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    同一條逐字全碼鍵流按兩種切法算：字内只看字碼内部，整句把字與字之間那一對也算進去
                  </Text>
                </div>
                <div
                  style={{
                    display: 手機 ? 'grid' : 'flex',
                    gridTemplateColumns: '1fr 1fr',
                    flexWrap: 'wrap',
                    gap: 手機 ? 18 : 32,
                  }}
                >
                  <數字條
                    名稱="字内當量"
                    值={句準.當量對比.單字均.toFixed(3)}
                    副={`${句準.當量對比.字内對數.toLocaleString()} 個字内鍵對`}
                  />
                  <數字條
                    名稱="整句當量"
                    值={句準.當量對比.連續均.toFixed(3)}
                    副={`含 ${句準.當量對比.跨字對數.toLocaleString()} 個字間過渡`}
                  />
                  <數字條
                    名稱="字間過渡"
                    值={句準.當量對比.跨字均.toFixed(3)}
                    副={`整句比字内 ${
                      句準.當量對比.連續均 - 句準.當量對比.單字均 >= 0 ? '+' : ''
                    }${(句準.當量對比.連續均 - 句準.當量對比.單字均).toFixed(3)}`}
                  />
                </div>
              </div>
            )}
            {句準.提前上屏 && (
              <div style={{ marginBottom: 16 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    flexWrap: 'wrap',
                    gap: '4px 10px',
                    marginBottom: 10,
                  }}
                >
                  <Text strong style={{ fontSize: 13 }}>
                    提前上屏
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    按前 {句準.提前上屏.句數.toLocaleString()} 句統計 · 前綴置信够（≥
                    99.5%）就當場提交，錯字會一路留到底
                  </Text>
                </div>
                <div
                  style={{
                    display: 手機 ? 'grid' : 'flex',
                    gridTemplateColumns: '1fr 1fr',
                    flexWrap: 'wrap',
                    gap: 手機 ? 18 : 32,
                  }}
                >
                  <數字條
                    名稱="覆蓋率"
                    值={`${句準.提前上屏.覆蓋率.toFixed(2)}%`}
                    副={`提前上屏 ${句準.提前上屏.上屏字數.toLocaleString()} / ${句準.提前上屏.字總數.toLocaleString()} 字`}
                  />
                  <數字條 名稱="上屏次數" 值={句準.提前上屏.次數均.toFixed(2)} 副="次 / 句" />
                  <數字條
                    名稱="殘留碼長"
                    值={`${句準.提前上屏.殘留均.toFixed(2)} 鍵`}
                    副="句末留給空格上屏"
                  />
                  <數字條
                    名稱="上屏準確"
                    值={`${句準.提前上屏.上屏準確率.toFixed(3)}%`}
                    副={`錯 ${句準.提前上屏.錯上屏字數.toLocaleString()} 字`}
                  />
                </div>
              </div>
            )}
            {逐鍵延遲 && 逐鍵延遲.鍵數 > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    flexWrap: 'wrap',
                    gap: '4px 10px',
                    marginBottom: 10,
                  }}
                >
                  <Text strong style={{ fontSize: 13 }}>
                    按鍵延遲
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    前 {逐鍵延遲.句數} 句 · {逐鍵延遲.鍵數.toLocaleString()}{' '}
                    鍵，每鍵都從頭解全前綴（非增量解碼，數值偏保守）
                    {逐鍵延遲.已中止 && '；已中止，只含已測部分'}
                  </Text>
                </div>
                <div
                  style={{
                    display: 手機 ? 'grid' : 'flex',
                    gridTemplateColumns: '1fr 1fr',
                    flexWrap: 'wrap',
                    gap: 手機 ? 18 : 32,
                    marginBottom: 12,
                  }}
                >
                  <數字條
                    名稱="每鍵均"
                    值={`${逐鍵延遲.均.toFixed(2)} ms`}
                    副={`p50 ${逐鍵延遲.p50.toFixed(2)} · p99 ${逐鍵延遲.p99.toFixed(1)}`}
                  />
                  <數字條
                    名稱="p95"
                    值={`${逐鍵延遲.p95.toFixed(1)} ms`}
                    副={`最大 ${逐鍵延遲.最大.toFixed(0)} ms`}
                  />
                  <數字條
                    名稱="超 30ms"
                    值={`${逐鍵延遲.超30.toLocaleString()} 鍵`}
                    副={`${((逐鍵延遲.超30 / Math.max(逐鍵延遲.鍵數, 1)) * 100).toFixed(2)}%`}
                  />
                  <數字條
                    名稱="超 100ms"
                    值={`${逐鍵延遲.超100.toLocaleString()} 鍵`}
                    副={`${((逐鍵延遲.超100 / Math.max(逐鍵延遲.鍵數, 1)) * 100).toFixed(2)}%`}
                  />
                </div>
                {逐鍵延遲.分段.length > 0 && (
                  <Table
                    size="small"
                    rowKey="名稱"
                    dataSource={逐鍵延遲.分段}
                    pagination={false}
                    tableLayout="fixed"
                    style={{ width: 手機 ? '100%' : 460 }}
                    columns={[
                      { title: '句内位置', dataIndex: '名稱', width: 手機 ? 96 : 150 },
                      {
                        title: '鍵數',
                        dataIndex: '鍵數',
                        width: 手機 ? 72 : 100,
                        align: 'right',
                        render: (值: number) => 值.toLocaleString(),
                      },
                      {
                        title: '均耗時',
                        dataIndex: '均',
                        align: 'right',
                        render: (值: number) => `${值.toFixed(2)} ms`,
                      },
                      {
                        title: 'p95',
                        dataIndex: 'p95',
                        width: 手機 ? 78 : 104,
                        align: 'right',
                        render: (值: number) => `${值.toFixed(1)} ms`,
                      },
                    ]}
                  />
                )}
              </div>
            )}
            {句準.錯例.length > 0 ? (
              <Table
                size="small"
                rowKey={(行, 序) => `${序}-${行.碼.slice(0, 12)}`}
                dataSource={句準.錯例}
                pagination={{ pageSize: 10, showSizeChanger: false }}
                columns={
                  手機
                    ? [
                        {
                          title: '原句 / 解碼首選',
                          dataIndex: '句子',
                          render: (值: string, 行: 句準結果['錯例'][number]) => (
                            <div>
                              <div style={{ fontSize: 13 }}>{值}</div>
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                {行.首選 || '（無候選）'}
                              </Text>
                            </div>
                          ),
                        },
                        {
                          title: '名次',
                          width: 96,
                          align: 'right',
                          render: (_: unknown, 行: 句準結果['錯例'][number]) => (
                            <div>
                              <div>{行.名次 >= 6 ? '候選外' : `第 ${行.名次}`}</div>
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                錯 {行.字錯}/{[...行.句子].length}
                              </Text>
                              <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                                替{行.錯型.替換} 删{行.錯型.删除} 插{行.錯型.插入}
                              </Text>
                            </div>
                          ),
                        },
                      ]
                    : [
                        { title: '原句', dataIndex: '句子', ellipsis: true },
                        { title: '解碼首選', dataIndex: '首選', ellipsis: true, width: 320 },
                        {
                          title: '名次',
                          dataIndex: '名次',
                          width: 80,
                          align: 'right',
                          render: (值: number) => (值 >= 6 ? '候選外' : 值),
                        },
                        {
                          title: '字錯',
                          dataIndex: '字錯',
                          width: 84,
                          align: 'right',
                          render: (值: number, 行: 句準結果['錯例'][number]) =>
                            `${值}/${[...行.句子].length}`,
                        },
                        {
                          title: '錯型',
                          width: 130,
                          align: 'right',
                          render: (_: unknown, 行: 句準結果['錯例'][number]) =>
                            `替 ${行.錯型.替換} · 删 ${行.錯型.删除} · 插 ${行.錯型.插入}`,
                        },
                      ]
                }
              />
            ) : (
              <Text type="secondary">
                没有錯例——原句全部排在第一位。方案的全碼本身足够唯一時就是這個結果，屬正常。
              </Text>
            )}
            <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: 12 }}>
              模型只用語料後 45,000 句訓練，測評取前{' '}
              {Math.min(句數, 當前語料?.length ?? 句數).toLocaleString()} 句。
              {上傳句庫 || 句數 <= 5000
                ? '兩者不重疊。'
                : '本次取到的句子有一部分在訓練集内，句準率僅供參考。'}
              句準率只看全碼能不能把整句拼出來，所以上面的「解碼句」可能比對比表裏的「參與統計」多幾句
              —— 那張表是兩套碼表任一缺字就整句跳過。
            </Paragraph>
            <Paragraph type="secondary" style={{ marginTop: 6, marginBottom: 0, fontSize: 12 }}>
              口徑對照虎符輸入法（hufu-ime-rust）的萬句基準：同爲逐字全碼連打。 「逐字首選」另對照
              AutoRime（Litles）的跟打方式——每敲完一個字的碼就按上屏首選，
              本頁用碼表字頻排序複現該口徑；它的首選來自 Rime 完整詞庫，本頁只有單字碼表，
              兩列可以並排看，但數值不可互換。
              句準率仍是整條鍵流一次性解碼的結果；上面的「提前上屏」另按前綴置信推導，
              只回答「一個鍵按下去能定多少字、句末還要等幾鍵」，與句準率分母不同，不可互相換算。
              「按鍵延遲」取前 100
              句、每鍵從頭解一次全前綴，比真增量解碼保守，看句首到句末的走勢即可。
              置信區間按句數給，500 句的 100% 和 5 萬句的 100% 不是同一個結論。 字準率按 micro
              口徑：全輪總錯字 ÷ 總字數，不是每句準確率再平均；錯字再按最優對齊拆成替換 / 删除 /
              插入（同 jiwer、FunASR 的 CER 口徑）。當量取本輪語料的逐字全碼鍵流，
              與「速度當量」頁的全字表字頻加權不同源，兩個數字不可互相換算。
            </Paragraph>
          </>
        )}
      </Card>
    </Space>
  )

  /* 逐句對比：把某一輪釘成基線，换方案／改參數重測後逐句看差在哪。
     只比兩邊都解碼成功的句子，缺字句不進分母。 */
  const 對比結果 = useMemo(() => {
    if (!基線 || !句準?.逐句) return null
    return 對比逐句(句準.逐句, 基線.逐句)
  }, [基線, 句準])

  const 基線標籤 = `${當前方案?.元數據?.方案名 ?? '當前碼表'} · ${句數.toLocaleString()} 句 · ${語料來源名}`

  const 差異表 = (標題: string, 列表: 逐句差異[], 總數: number, 本輪在前: boolean) => (
    <div>
      <區塊題>
        <Text strong>{標題}</Text>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {總數.toLocaleString()} 句{列表.length < 總數 ? `，顯示前 ${列表.length}` : ''}
        </Text>
      </區塊題>
      {列表.length === 0 ? (
        <Text type="secondary">没有。</Text>
      ) : (
        <Table
          size="small"
          rowKey={(行, 序) => `${序}-${行.句子.slice(0, 12)}`}
          dataSource={列表}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          columns={
            手機
              ? [
                  {
                    title: '原句 / 兩邊首選',
                    dataIndex: '句子',
                    render: (值: string, 行: 逐句差異) => (
                      <div>
                        <div style={{ fontSize: 13 }}>{值}</div>
                        <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                          本輪：{行.甲首選 || '（無候選）'}
                          {行.甲名次 >= 6 ? '（候選外）' : `（第 ${行.甲名次}）`}
                        </Text>
                        <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                          基線：{行.乙首選 || '（無候選）'}
                          {行.乙名次 >= 6 ? '（候選外）' : `（第 ${行.乙名次}）`}
                        </Text>
                      </div>
                    ),
                  },
                ]
              : [
                  { title: '原句', dataIndex: '句子', ellipsis: true },
                  {
                    title: 本輪在前 ? '本輪首選（判對）' : '本輪首選（判錯）',
                    dataIndex: '甲首選',
                    ellipsis: true,
                    width: 300,
                    render: (值: string, 行: 逐句差異) =>
                      `${值 || '（無候選）'}${行.甲名次 >= 6 ? '（候選外）' : `（第 ${行.甲名次}）`}`,
                  },
                  {
                    title: 本輪在前 ? '基線首選（判錯）' : '基線首選（判對）',
                    dataIndex: '乙首選',
                    ellipsis: true,
                    width: 300,
                    render: (值: string, 行: 逐句差異) =>
                      `${值 || '（無候選）'}${行.乙名次 >= 6 ? '（候選外）' : `（第 ${行.乙名次}）`}`,
                  },
                ]
          }
        />
      )}
    </div>
  )

  const 對比内容 = (
    <Card size="small" title="逐句對比（本輪 vs 基線）">
      <Space orientation="vertical" size={14} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          title="把一輪結果釘成基線，再换方案或改參數重測，就能逐句看到差在哪。"
          description="只比兩邊都解碼成功的句子；光看兩個句準率點估計分不出「真的更好」還是噪聲（1000 句的 95% 置信區間約 ±3%）。"
        />
        <Space wrap size={10}>
          <Button
            disabled={!句準?.逐句}
            onClick={() => {
              if (!句準?.逐句) return
              const 新基線: 對比基線 = {
                標籤: 基線標籤,
                逐句: 句準.逐句,
                句數: 句準.句數,
                首準率: 句準.首準率,
              }
              設置基線(新基線)
              message.success(
                存基線(新基線) ? '已把本輪結果設爲基線' : '已設爲基線（明細太大，重新整理後會丢）'
              )
            }}
          >
            把本輪設爲基線
          </Button>
          {基線 && (
            <Button
              onClick={() => {
                設置基線(null)
                存基線(null)
              }}
            >
              清除基線
            </Button>
          )}
          {基線 && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              基線：{基線.標籤}（句準 {基線.首準率.toFixed(2)}%）
            </Text>
          )}
        </Space>
        {!基線 && <Text type="secondary">尚未設定基線：先測一輪，點「把本輪設爲基線」。</Text>}
        {基線 && !句準?.逐句 && (
          <Text type="secondary">
            本輪没有逐句明細（還没測評，或測評被中止在一句都没算完的時候）。
          </Text>
        )}
        {對比結果 && (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32 }}>
              <數字條 名稱="共同句" 值={對比結果.共同句數.toLocaleString()} />
              <數字條
                名稱="本輪句準率"
                值={`${對比結果.甲句準率.toFixed(2)}%`}
                副={`字準 ${對比結果.甲字準率.toFixed(3)}%`}
              />
              <數字條
                名稱="基線句準率"
                值={`${對比結果.乙句準率.toFixed(2)}%`}
                副={`字準 ${對比結果.乙字準率.toFixed(3)}%`}
              />
              <數字條
                名稱="僅本輪判對"
                值={對比結果.僅甲判對總數.toLocaleString()}
                副="本輪對、基線錯"
              />
              <數字條
                名稱="僅基線判對"
                值={對比結果.僅乙判對總數.toLocaleString()}
                副="基線對、本輪錯"
              />
              <數字條
                名稱="配對檢驗 p"
                值={對比結果.配對.p值.toFixed(4)}
                副={
                  對比結果.配對.僅甲對 + 對比結果.配對.僅乙對 === 0
                    ? '没有分歧句'
                    : 對比結果.配對.p值 < 0.05
                      ? 對比結果.配對.僅甲對 > 對比結果.配對.僅乙對
                        ? '顯着：本輪更好'
                        : '顯着：本輪更差'
                      : '不顯着：差距在噪聲内'
                }
              />
            </div>
            <Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
              McNemar 配對檢驗只看不一致的句子（僅本輪對 {對比結果.配對.僅甲對} 句、僅基線對{' '}
              {對比結果.配對.僅乙對} 句）：p &lt; 0.05 才能説這點差距不是噪聲。 兩者皆對{' '}
              {對比結果.兩者皆對.toLocaleString()} 句、皆錯 {對比結果.兩者皆錯.toLocaleString()}{' '}
              句。
            </Paragraph>
            {差異表('僅本輪判對（本輪對、基線錯）', 對比結果.僅甲判對, 對比結果.僅甲判對總數, true)}
            {差異表(
              '僅基線判對（基線對、本輪錯）',
              對比結果.僅乙判對,
              對比結果.僅乙判對總數,
              false
            )}
          </>
        )}
      </Space>
    </Card>
  )

  return (
    <頁面容器>
      <div>
        <Space align="center" size={10} wrap>
          <Title level={4} style={{ margin: 0 }}>
            整句測評
          </Title>
          {當前方案?.元數據?.方案名 && <Tag bordered={false}>方案：{當前方案.元數據.方案名}</Tag>}
        </Space>
        <Paragraph type="secondary" style={{ margin: '6px 0 0' }}>
          拿真實句子模擬一次連續打完：解碼準不準（句準率）、按鍵省不省（按鍵 / 選重 / 當量）、
          落鍵順不順手（連擊 / 字根手感），一頁看完。
        </Paragraph>
      </div>

      {!處理後碼表 && (
        <Alert
          type="warning"
          showIcon
          title="尚未載入碼表"
          description="整句測評需要方案的單字與詞語碼表。請先到「碼表處理」頁上傳碼表或恢復當前方案。"
        />
      )}

      {語料錯誤 && <Alert type="error" showIcon title={`語料加載失敗：${語料錯誤}`} />}

      {錯誤信息 && (
        <Alert type="error" showIcon closable title={錯誤信息} onClose={() => 設置錯誤信息(null)} />
      )}

      <吸頂列 ref={工具列容器} $可吸頂={工具列可吸頂} $吸頂={工具列可吸頂 && 工具列吸頂}>
        <Card size="small" styles={{ body: { padding: '12px 16px' } }}>
          <工具列>
            <Space wrap size={10}>
              <Text type="secondary">語料</Text>
              <Text strong>{語料來源名}</Text>
              {當前語料 ? (
                <Text type="secondary">共 {當前語料.length.toLocaleString()} 句</Text>
              ) : (
                語料載入中 && <Text type="secondary">加載中…</Text>
              )}
              <工具列分隔 type="vertical" />
              <Text type="secondary">測評句數</Text>
              <Select
                value={句數}
                onChange={設置句數}
                options={句數選項列表}
                style={{ width: 132 }}
                disabled={!當前語料}
              />
              <Upload
                accept=".txt,.tsv,text/plain,text/tab-separated-values"
                showUploadList={false}
                beforeUpload={file => {
                  const 讀取 = new FileReader()
                  讀取.onload = () => {
                    const 文本 = String(讀取.result ?? '')
                    /* 先看是不是帶表頭的 TSV（nova-eval 那種 id/split/domain/sentence）：
                       是就原樣保留每一行與它的 id、領域，不做任何過濾——
                       否則導出的 id<TAB>首選 交回外部打分器會對不上號。 */
                    const 標註 = 解析標註語料(文本)
                    let 句子: string[]
                    let 領域: string[] | null = null
                    let 編號: string[] | null = null
                    let 提示: string
                    if (標註) {
                      句子 = 標註.句子
                      領域 = 標註.領域
                      編號 = 標註.編號
                      提示 = 標註語料摘要(標註)
                    } else {
                      /* 整篇文章直接按行讀會得到帶標點的長句，句準率失真：
                         走切分管線（按 ，。, 切、純漢字、≥4 字、丢掉含數字字母與頓號書名號的片段） */
                      const { 句子: 切出, 統計 } = 切分上傳語料(文本)
                      句子 = 切出
                      提示 = 語料統計摘要(統計)
                      if (句子.length === 0) {
                        message.error(
                          `文件裏没有可用的中文句子：切出 ${統計.切出片段} 段，全部被過濾（${提示}）`
                        )
                        return
                      }
                    }
                    if (句子.length === 0) {
                      message.error('文件裏没有可用的句子（sentence 列全爲空）')
                      return
                    }
                    設置上傳句庫(句子)
                    設置上傳領域(領域)
                    設置上傳編號(編號)
                    設置上傳檔名(file.name)
                    // 語料比當前句數還短時，檔位要收回來，否則選中的是一個不存在的數
                    設置句數(現 => Math.min(現, 句子.length))
                    設置結果(null)
                    設置句準(null)
                    // 換了語料：正在跑的那輪作廢，免得到時候把舊語料的結果寫回來
                    運行序號.current += 1
                    設置計算中(false)
                    message.success(`已載入 ${提示}`)
                  }
                  讀取.readAsText(file, 'utf-8')
                  return false
                }}
              >
                <Button icon={<UploadOutlined />}>上傳句子</Button>
              </Upload>
              {/* nova-eval 公開集：執行時從上游 CDN 拉，數據不入本站倉庫 */}
              <Button
                icon={<CloudDownloadOutlined />}
                onClick={() => void 抓取nova語料()}
                loading={nova抓取中}
              >
                抓取 nova-eval 語料
              </Button>
              {上傳句庫 && (
                <Button
                  onClick={() => {
                    設置上傳句庫(null)
                    設置上傳領域(null)
                    設置上傳編號(null)
                    設置上傳檔名('')
                    設置是nova語料(false)
                    設置結果(null)
                    設置句準(null)
                    運行序號.current += 1
                    設置計算中(false)
                  }}
                >
                  恢復内置語料
                </Button>
              )}
            </Space>

            <Space size={14} wrap>
              {計算中 && <解碼進度 設置器={進度設置器} />}
              <Button
                type="primary"
                icon={<ReloadOutlined />}
                onClick={() => void 執行測評()}
                loading={計算中}
                disabled={!處理後碼表 || 待測句子.length === 0}
              >
                {參數已變更 ? '重新測評' : '開始測評'}
              </Button>
              {/* 幾萬句要跑幾分鐘，以前只能刷新頁面——而刷新又會清掉碼表 */}
              {計算中 && (
                <Button
                  danger
                  icon={<StopOutlined />}
                  onClick={() => {
                    中止標記.current = true
                  }}
                >
                  停止
                </Button>
              )}
            </Space>
            {語料元數據 && (
              <Text type="secondary" style={{ flexBasis: '100%', fontSize: 12 }}>
                語料：{語料元數據摘要(語料元數據)}
                {上傳領域 ? ' · 帶領域標籤，測評後看「按領域」' : ''}
              </Text>
            )}
            {/* 内置語料没有领域標籤，「按領域」永遠不會出現——得提示用户从哪裏拿到 */}
            {!上傳領域 && !是nova語料 && (
              <Text type="secondary" style={{ flexBasis: '100%', fontSize: 12 }}>
                内置語料没有领域標籤，看不到「按領域」統計；點「抓取 nova-eval 語料」可換成 23
                領域的公開評測集。
              </Text>
            )}
            {參數已變更 && !計算中 && (
              <Text type="secondary" style={{ flexBasis: '100%', fontSize: 12 }}>
                參數已變更，下面的結果還是上一次的；按「重新測評」才會更新。
              </Text>
            )}
          </工具列>
        </Card>
      </吸頂列>

      {上傳領域 && (
        <Alert
          type="info"
          showIcon
          title="已識别帶標籤的評測語料（TSV）"
          description="每一行連同它的 id 與領域標籤原樣保留，没有做任何過濾或改寫，導出的結果文件才能和原表對上號；zrm、pinyin、context 之類用不上的列直接忽略。語料本身的許可歸原作者，本頁不内置任何第三方語料，只在你本機解析。若用的是 nova-ime/nova-eval 的 data/nova-eval.tsv：該倉庫不對數據另授許可，其中多個來源僅限科研或非商用，請只用於評測。"
        />
      )}

      {/* nova-eval 語料的出處與許可：必須讓人知道這批句子不是本站自有的，
          以及哪些領域僅限研究、哪些許可未知——别拿去商用了 */}
      {是nova語料 && (
        <Alert
          type="warning"
          showIcon
          title="語料來自 nova-eval 公開評測集（執行時抓取，未入本站倉庫）"
          description={
            <span>
              共 {語料元數據?.句數.toLocaleString() ?? ''} 句、
              {語料元數據?.領域數 ?? 0} 個領域，取自{' '}
              <a href={NOVA_EVAL出處} target="_blank" rel="noreferrer">
                nova-ime/nova-eval
              </a>
              。該倉庫的 MIT 許可只覆蓋代碼，<b>data/ 下的句子各有原數據集許可</b>
              ：其中 3 組僅限研究或非商業、6 組許可未知，各領域狀態見下方「按領域」表的許可列。
              本頁只供評測使用，商業用途請自行核對各原數據集条款。
            </span>
          }
        />
      )}

      {簡碼指標 && 結果 && (
        <Tabs
          activeKey={視圖}
          onChange={鍵 => 設置視圖(鍵 as 視圖鍵)}
          items={[
            { key: '概覽', label: '整句概覽', children: 概覽内容 },
            {
              key: '連擊',
              label: '連擊分析',
              children: (
                <Card size="small">
                  <連擊分析面板 />
                </Card>
              ),
            },
            {
              key: '手感',
              label: '字根手感',
              children: (
                <Card size="small">
                  <字根手感面板 />
                </Card>
              ),
            },
            { key: '對比', label: '逐句對比', children: 對比内容 },
          ]}
        />
      )}

      {/* 缺字句清單：統計只存前 20 條，腳註放不下，點開看全 */}
      <Modal
        title={`缺字跳過的句子（${結果?.缺字例.length ?? 0} 條${(結果?.缺字句數 ?? 0) > (結果?.缺字例.length ?? 0) ? `，顯示前 ${結果?.缺字例.length}` : ''}）`}
        open={缺字展開}
        onCancel={() => 設置缺字展開(false)}
        footer={null}
        width={620}
      >
        <Paragraph type="secondary" style={{ fontSize: 12 }}>
          兩套碼表任一缺字就整句跳過；括號裏是這句缺的字（最多列 5 個）。
        </Paragraph>
        <div style={{ maxHeight: '50vh', overflow: 'auto' }}>
          {(結果?.缺字例 ?? []).map(例 => (
            <div
              key={例}
              style={{
                padding: '6px 0',
                borderBottom: '1px solid #f0f0f0',
                fontSize: 13,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {例}
            </div>
          ))}
        </div>
      </Modal>
    </頁面容器>
  )
}

export default 整句測評頁
