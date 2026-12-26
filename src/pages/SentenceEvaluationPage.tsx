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
  Grid,
  Modal,
  message,
  Progress,
  Segmented,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
  Upload,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useAtom, useSetAtom } from 'jotai'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import styled from 'styled-components'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import { 當量表原子狀態 } from '@/atoms/equivTable'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 整句測評摘要原子狀態 } from '@/atoms/sentenceSummary'
import { BigramAnalysisPanel } from '@/components/BigramAnalysisPanel'
import { useIsStuck } from '@/hooks/useIsStuck'
import type { 語料元數據 } from '@/services/corpusMeta'
import { 文本哈希, 計算語料元數據, 語料元數據摘要 } from '@/services/corpusMeta'
import { 切分上傳語料, 語料統計摘要 } from '@/services/corpusPipeline'
import { 標註語料摘要, 解析標註語料 } from '@/services/corpusTsv'
import { 當量表服務實例 } from '@/services/equivTableService'
import type { 測評清單 } from '@/services/evaluationManifest'
import {
  序列化測評清單,
  建立測評清單,
  測評清單摘要,
  計算碼表指紋,
} from '@/services/evaluationManifest'
import {
  NOVA_EVAL出處,
  nova摘要,
  type nova評測集,
  取領域中文名,
  取領域許可,
  抓取nova評測集,
  許可等級文案,
} from '@/services/novaEvalCorpus'
import { 保存測評緩存, 清除測評緩存, 生成測評緩存鍵, 讀取測評緩存 } from '@/services/sentenceCache'
import {
  候選上限,
  type 分領域項,
  type 句準結果,
  提前上屏置信門檻,
  提前上屏默認上限,
  提前狀態機默認上限,
} from '@/services/sentenceEngine'
import type {
  整句指標介面,
  整句測評結果介面,
  選重次數分佈項,
} from '@/services/sentenceEvaluationService'
import { 建立整句測評摘要, 計算整句測評 } from '@/services/sentenceEvaluationService'
import { 下載文本文件, 生成首選結果文件 } from '@/services/sentenceExportService'
import { worker可用, 中止Worker, 請求Worker } from '@/services/workerClient'
import type { 整句回傳 } from '@/services/workerTypes'
import type { 處理後的碼表結果介面 } from '@/types'
import { 默認選重鍵表 } from '@/types/scheme'

const { Title, Paragraph, Text } = Typography

/* 默認語料的單例抓取：StrictMode 下進頁 effect 會跑兩次，手動重試也可能並發。
   共用同一個 promise，避免重複拉 CDN；手動重試時先清掉重新抓。 */
let nova語料請求: Promise<nova評測集> | null = null

/* 内容區（MainLayout 的 ContentInner）已自帶 24px 内邊距與 1400px 限寬，
   這裏不再加一層 padding / max-width，否則表格白白少 48px 可用寬度。 */
const 頁面容器 = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`

const 工具列 = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
`

/* 工具列吸附在内容區頂上。進度條與「停止」原本只在第一屏，滚下去看結果就
   兩樣都丢了，全量語料要跑幾十秒時尤其難受。吸頂後下方 16px 的容器間距會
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
  省: '#1d756b',
  費: '#c0392b',
} as const

/** 一輪測評用的參數快照：與當前值比對，就知道擺着的結果是不是舊參數算的 */
interface 測評參數 {
  碼表: unknown
  語料: string[] | null
  delta主排序: boolean
  詞碼模式: boolean
  帶上下文: boolean
  提前狀態機: boolean
}

/** 結果緩存狀態：命中時在工具列説明「這輪没重算」，並給出緩存時間 */
interface 緩存狀態 {
  命中: boolean
  時間戳: number
}

/* 全碼／簡碼對比用縱表：一行一個指標。之前是 10 列 × 2 行的橫表，
   手機要橫滚、簡碼行的句準列永遠是「-」，還看不出簡碼到底省了多少。 */
interface 對比指標配置 {
  名稱: string
  取值: (指標: 整句指標介面) => number
  格式: (值: number) => string
  /** 碼長類指標可跳到「簡碼效率」看不同簡碼數量的加權碼長 */
  可跳轉效率?: boolean
}

// 這幾項都是越低越好，故「簡碼 vs 全碼」一律按降幅判斷優劣
const 對比指標配置表: 對比指標配置[] = [
  {
    名稱: '每字按鍵',
    取值: 指標 => 指標.每字按鍵,
    格式: 值 => 值.toFixed(3),
    可跳轉效率: true,
  },
  { 名稱: '每字碼長', 取值: 指標 => 指標.每字碼長, 格式: 值 => 值.toFixed(2), 可跳轉效率: true },
  {
    名稱: '每句按鍵',
    取值: 指標 => 指標.每句按鍵,
    格式: 值 => 值.toFixed(1),
    可跳轉效率: true,
  },
  { 名稱: '選重率', 取值: 指標 => 指標.選重率, 格式: 值 => `${值.toFixed(2)}%` },
  { 名稱: '鍵均當量', 取值: 指標 => 指標.鍵均當量, 格式: 值 => 值.toFixed(3) },
  { 名稱: '同指連擊', 取值: 指標 => 指標.同指率, 格式: 值 => `${值.toFixed(2)}%` },
]

interface 對比行 {
  名稱: string
  格式: (值: number) => string
  全碼值: number
  簡碼值: number
  可跳轉效率?: boolean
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

/* 選重次數分佈：0–4 次與 5+ 合計，全碼／簡碼並排。兩個分母（單元、句子）分開列，
   合在一張表裏但用表名標清楚，免得使用者拿單元的比率去對句子的分位。 */
interface 選重分佈行 {
  標籤: string
  全碼數: number
  全碼比例: number
  簡碼數: number
  簡碼比例: number
}

const 建立選重分佈數據 = (全碼: 選重次數分佈項[], 簡碼: 選重次數分佈項[]): 選重分佈行[] => {
  const 對照 = new Map(簡碼.map(項 => [項.次數, 項]))
  return 全碼.map(項 => {
    const 簡 = 對照.get(項.次數)
    return {
      標籤: 項.標籤,
      全碼數: 項.數量,
      全碼比例: 項.比例,
      簡碼數: 簡?.數量 ?? 0,
      簡碼比例: 簡?.比例 ?? 0,
    }
  })
}

const 建立選重分佈列 = (手機: boolean): ColumnsType<選重分佈行> => [
  { title: '選重次數', dataIndex: '標籤', width: 手機 ? 92 : 140 },
  {
    title: '全碼',
    align: 'right',
    render: (_: unknown, 行: 選重分佈行) => (
      <div>
        <div>{行.全碼比例.toFixed(2)}%</div>
        <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
          {行.全碼數.toLocaleString()} 個
        </Text>
      </div>
    ),
  },
  {
    title: '簡碼',
    align: 'right',
    render: (_: unknown, 行: 選重分佈行) => (
      <div>
        <div>{行.簡碼比例.toFixed(2)}%</div>
        <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
          {行.簡碼數.toLocaleString()} 個
        </Text>
      </div>
    ),
  },
]

/* 手指分佈：九根手指 + 手别均衡，全碼/簡碼並排看換简码後負擔有没有從左手搬到右手 */
interface 手指分佈行 {
  手指: string
  手别: string
  全碼鍵數: number
  全碼比例: number
  簡碼鍵數: number
  簡碼比例: number
}

const 建立手指分佈列 = (手機: boolean): ColumnsType<手指分佈行> => [
  { title: '手指', dataIndex: '手指', width: 手機 ? 88 : 120 },
  {
    title: '全碼',
    align: 'right',
    render: (_: unknown, 行: 手指分佈行) => (
      <div>
        <div>{行.全碼比例.toFixed(2)}%</div>
        <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
          {行.全碼鍵數.toLocaleString()} 鍵
        </Text>
      </div>
    ),
  },
  {
    title: '簡碼',
    align: 'right',
    render: (_: unknown, 行: 手指分佈行) => (
      <div>
        <div>{行.簡碼比例.toFixed(2)}%</div>
        <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
          {行.簡碼鍵數.toLocaleString()} 鍵
        </Text>
      </div>
    ),
  },
  {
    title: '變化',
    align: 'right',
    width: 手機 ? 86 : 120,
    render: (_: unknown, 行: 手指分佈行) => (
      <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        {行.簡碼比例 - 行.全碼比例 >= 0 ? '+' : ''}
        {(行.簡碼比例 - 行.全碼比例).toFixed(2)} pp
      </span>
    ),
  },
]

const 建立對比列 = (手機: boolean): ColumnsType<對比行> => [
  {
    title: '指標',
    dataIndex: '名稱',
    width: 手機 ? '34%' : '36%',
    render: (名稱: string, 行) =>
      行.可跳轉效率 ? (
        <Link
          to="/analysis?tab=efficiency"
          title="查看簡碼效率（不同簡碼數量的加權碼長）"
          style={{ color: '#1d756b' }}
        >
          {名稱}
        </Link>
      ) : (
        名稱
      ),
  },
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
  {
    title: '領域',
    dataIndex: '名稱',
    width: 手機 ? 112 : 220,
    ellipsis: true,
    /* 顯示中文名，原始 slug 留作懸停提示；分組與許可仍按 slug，翻譯不影響口徑 */
    render: (名: string) => <span title={名}>{取領域中文名(名)}</span>,
  },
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
const DecodeProgress: React.FC<{ 設置器: React.RefObject<進度寫入 | null> }> = ({ 設置器 }) => {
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

type 視圖鍵 = '概覽' | '詳細' | '選重' | '連擊'
/** 進度條的寫入口：百分 + 可選的階段名（整句解碼） */
type 進度寫入 = (百分: number, 階段?: string) => void

const SentenceEvaluationPage: React.FC = () => {
  const [碼表數據] = useAtom(碼表原子狀態)
  const [當前方案] = useAtom(當前方案原子狀態)
  const [當量表] = useAtom(當量表原子狀態)
  const 設置整句測評摘要 = useSetAtom(整句測評摘要原子狀態)

  const 處理後碼表 = 碼表數據 as 處理後的碼表結果介面 | null

  /* 語料默認是 nova-eval 公開評測集：進頁抓取、全量 5736 句。
     上傳句庫 這個名字沿用——它同時承接默認集與用户上傳的語料。 */
  const [語料錯誤, 設置語料錯誤] = useState<string | null>(null)
  const [上傳句庫, 設置上傳句庫] = useState<string[] | null>(null)
  const [上傳檔名, 設置上傳檔名] = useState('')
  /* 上傳的是帶表頭的 TSV 時才有：與 上傳句庫 同序同長 */
  const [上傳領域, 設置上傳領域] = useState<string[] | null>(null)
  const [上傳編號, 設置上傳編號] = useState<string[] | null>(null)
  const [上傳分片, 設置上傳分片] = useState<string[] | null>(null)
  const [上傳上下文, 設置上傳上下文] = useState<string[] | null>(null)
  /* 語料來自 nova-eval 公開集時爲 true：頁面要顯示出處與各領域的許可狀態 */
  const [是nova語料, 設置是nova語料] = useState(false)
  const [nova抓取中, 設置nova抓取中] = useState(false)
  const [結果, 設置結果] = useState<整句測評結果介面 | null>(null)
  const [句準, 設置句準] = useState<句準結果 | null>(null)
  /* 碼表 / 模型 SHA-256、語料哈希、seed 與參數快照，隨結果一起導出 */
  const [測評清單, 設置測評清單] = useState<測評清單 | null>(null)
  const [緩存狀態, 設置緩存狀態] = useState<緩存狀態 | null>(null)
  /* 進度條的寫入口由子組件註册，頁面本身不再跟着每次進度更新重排 */
  const 進度設置器 = useRef<進度寫入 | null>(null)
  const [計算中, 設置計算中] = useState(false)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [句準錯誤, 設置句準錯誤] = useState<string | null>(null)
  const [視圖, 設置視圖] = useState<視圖鍵>('概覽')
  const [缺字展開, 設置缺字展開] = useState(false)
  const [缺字原因展開, 設置缺字原因展開] = useState(false)
  /* 導出給 nova-eval 時是否做歸一化；默認關＝嚴格口徑 */
  const [導出歸一化, 設置導出歸一化] = useState(false)
  /* 4-gram delta 重排只當對比統計時不影響主指標；打開後套用到主排序並重算 */
  const [delta主排序, 設置delta主排序] = useState(false)
  /* 上游對齊開關：鍵流模式（Hime 最長匹配詞碼）、帶上下文、逐鍵狀態機 */
  const [詞碼模式, 設置詞碼模式] = useState(false)
  const [帶上下文, 設置帶上下文] = useState(false)
  const [提前狀態機, 設置提前狀態機] = useState(false)
  /* 當量表没拿到（網絡／路徑問題）：當量相關指標會是 0，得在頁面上説清楚，
     否則用户看到的是一排 0.000，以爲是算錯了 */
  const [當量缺失, 設置當量缺失] = useState(false)
  /* 上一輪測評用的是什麽參數：換了碼表／語料但没重測時，結果是舊的 */
  const [上次測評參數, 設置上次測評參數] = useState<測評參數 | null>(null)
  /* 進頁只自動跑一次：碼表與 nova 語料都到位才開跑（默認全量 5736 句）。
     之後換語料一律等用户按按鈕，不再偷偷開跑。 */
  const 已自動測評 = useRef(false)

  /* 當量表不再靠 atom 傳遞：`<Provider>` 下服務寫入的 store 與 useAtom 讀的不是同一個
     （實測：服務加載成功 2,116 個鍵對，本頁讀到的仍是空表，於是「鍵均當量」一直是 0）。
     改成測評時直接取返回值，跟「速度當量」頁一致。 */

  const 當前語料 = 上傳句庫
  const 語料來源名 = 是nova語料
    ? 'nova-eval 公開評測集'
    : 上傳句庫
      ? `上傳：${上傳檔名 || '句子文件'}`
      : '語料載入中…'

  /* 測評永遠跑整份語料，不再分檔：nova-eval 默認 5,736 句，上傳多少就測多少 */
  const 待測句子 = useMemo(() => 當前語料 ?? [], [當前語料])

  /* 領域標籤與 待測句子 同序同長，索引一一對應 */
  const 待測領域 = useMemo(() => 上傳領域, [上傳領域])
  const 待測分片 = useMemo(() => 上傳分片, [上傳分片])
  const 待測上下文 = useMemo(() => 上傳上下文, [上傳上下文])
  const 有上下文 = !!帶上下文 && !!待測上下文?.some(文 => 文)

  const 語料元數據 = useMemo<語料元數據 | null>(
    () => (當前語料 ? 計算語料元數據(當前語料, 上傳領域) : null),
    [當前語料, 上傳領域]
  )

  const 選重鍵表 = 當前方案?.方案參數?.選重鍵表 ?? 默認選重鍵表

  /* 一次測評可能跑幾秒：用户在途中換語料時，舊的那輪必須作廢，
     否則兩輪的進度條與結果會互相覆蓋（舊的晚回來就把新的蓋掉）。
     每次啓動 +1，異步回來的每一處都先比對序號。 */
  const 運行序號 = useRef(0)
  /* 用户按「停止」時置真：解碼器每批問一次，命中就把已算完的部分交回來 */
  const 中止標記 = useRef(false)
  /* 碼表只克隆進 worker 一次；之後同一方案反覆測評都複用 worker 内緩存的詞圖 */
  const 碼表會話 = useRef(new WeakMap<object, number>())
  const 會話序號 = useRef(0)

  /* 把 nova-eval 這一輪壓成摘要留給方案對比：其它語料（上傳）的數字不能和基準並排，
     所以只在默認語料上發佈；中止的半輪也不發佈，避免把部分結果當成完整結果。 */
  const 發佈對比摘要 = useCallback(
    (測評結果: 整句測評結果介面, 句準結果: 句準結果, 清單: 測評清單) => {
      if (!是nova語料 || 清單.語料.檔名 !== 'nova-eval.tsv') return
      設置整句測評摘要(
        建立整句測評摘要({
          結果: 測評結果,
          句準: 句準結果,
          語料: {
            來源: 清單.語料.來源,
            句數: 清單.語料.句數,
            字數: 清單.語料.字數,
            領域數: 清單.語料.領域數,
            哈希: 清單.語料.哈希,
          },
        })
      )
    },
    [是nova語料, 設置整句測評摘要]
  )

  const 執行測評 = useCallback(
    async (強制重測 = false) => {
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
      設置錯誤信息(null)
      設置句準錯誤(null)

      try {
        /* 當量表：服務内部有緩存，重複調用不會重新下載；拿不到就跳過當量，不擋測評 */
        let 有效當量表 = 當量表
        if (Object.keys(有效當量表).length === 0) {
          有效當量表 = await 當量表服務實例.加載當量表().catch((): Record<string, number> => ({}))
        }
        const 可用當量表 = Object.keys(有效當量表).length > 0 ? 有效當量表 : undefined
        const 當量表命中 = 可用當量表 !== undefined
        設置當量缺失(!當量表命中)

        /* 緩存鍵要鎖住所有會影響數字的東西。語料哈希只含句子，領域標籤另算，
         因爲「按領域」表會隨標籤變化。碼表指紋按結構算，换解析參數也不會誤命中。 */
        const 碼表指紋 = await 計算碼表指紋(處理後碼表)
        if (序號 !== 運行序號.current) return
        const 鍵 = 生成測評緩存鍵({
          碼表指紋,
          語料哈希: 語料元數據?.哈希 ?? 文本哈希(待測句子.join('\n')),
          領域哈希: 文本哈希((待測領域 ?? []).join('\n')),
          方案標識符: 當前方案?.元數據?.標識符 ?? '',
          選重鍵表,
          當量表命中,
          delta主排序,
          詞碼模式,
          帶上下文: 有上下文,
          提前狀態機,
          分片哈希: 文本哈希((待測分片 ?? []).join('\n')),
        })
        if (!強制重測) {
          const 緩存 = await 讀取測評緩存(鍵)
          if (緩存 && 序號 === 運行序號.current) {
            設置結果(緩存.結果)
            設置句準(緩存.句準)
            設置測評清單(緩存.清單)
            發佈對比摘要(緩存.結果, 緩存.句準, 緩存.清單)
            設置上次測評參數({
              碼表: 處理後碼表,
              語料: 當前語料,
              delta主排序,
              詞碼模式,
              帶上下文: 有上下文,
              提前狀態機,
            })
            設置緩存狀態({ 命中: true, 時間戳: 緩存.時間戳 })
            設置缺字展開(false)
            設置計算中(false)
            return
          }
        }
        if (序號 !== 運行序號.current) return
        設置計算中(true)
        設置句準(null)
        設置測評清單(null)
        設置緩存狀態(null)
        設置缺字展開(false)

        // 一、按鍵／選重／當量（純統計，同步）
        const 測評結果 = 計算整句測評(處理後碼表, 待測句子, {
          當量表: 可用當量表,
          選重鍵表,
        })
        if (序號 !== 運行序號.current) return
        設置結果(測評結果)
        設置上次測評參數({
          碼表: 處理後碼表,
          語料: 當前語料,
          delta主排序,
          詞碼模式,
          帶上下文: 有上下文,
          提前狀態機,
        })

        // 二、句準率：全部交給 worker，主頁只收進度與最終結果
        if (!worker可用()) throw new Error('分析 Worker 不可用，請刷新頁面重試')
        let 會話 = 碼表會話.current.get(處理後碼表)
        const 首次 = 會話 === undefined
        if (首次) {
          會話 = ++會話序號.current
          碼表會話.current.set(處理後碼表, 會話)
        }
        const 解碼結果 = await 請求Worker<整句回傳>(
          {
            類型: 'sentence',
            會話: 會話 as number,
            碼表: 首次 ? 處理後碼表 : undefined,
            句子列: 待測句子,
            領域: 待測領域 ?? undefined,
            當量表: 可用當量表,
            保留逐句: true,
            delta主排序,
            詞碼模式,
            提前狀態機,
            提前狀態機上限: 提前狀態機默認上限,
            上文: 有上下文 ? (待測上下文 ?? undefined) : undefined,
            分片: 待測分片 ?? undefined,
          },
          (完成, _總, 名稱) => {
            if (序號 !== 運行序號.current) return
            // worker 内已按 120ms 節流；這裏只把百分寫進子組件的進度條
            進度設置器.current?.(完成, 名稱)
          }
        )
        if (序號 !== 運行序號.current) return
        // 一句都没算完就停了：不擺一張全是 0 的表，只説一句
        if (解碼結果.句準.已中止 && 解碼結果.句準.句數 === 0) {
          message.info('已停止測評，没有句子完成解碼')
          return
        }
        設置句準(解碼結果.句準)
        /* 清單與結果同一輪：碼表 / 模型 SHA-256、語料哈希、seed 與全部參數都固化下来 */
        const 清單 = await 建立測評清單({
          碼表: 處理後碼表,
          方案: {
            方案名: 當前方案?.元數據?.方案名,
            標識符: 當前方案?.元數據?.標識符,
            碼表哈希值: 當前方案?.碼表元數據?.哈希值,
            總字符數: 當前方案?.碼表元數據?.總字符數,
          },
          語料來源: 語料來源名,
          語料檔名: 是nova語料 ? 'nova-eval.tsv' : 上傳檔名,
          語料元數據,
          選重鍵表,
          提前上屏上限: 提前上屏默認上限,
          提前上屏門檻: 提前上屏置信門檻,
          當量表命中,
          delta表命中: 解碼結果.delta表命中,
          delta主排序,
          詞碼模式,
          帶上下文: 有上下文,
          提前狀態機,
          句準: 解碼結果.句準,
        })
        if (序號 === 運行序號.current) {
          設置測評清單(清單)
          if (!解碼結果.句準.已中止) 發佈對比摘要(測評結果, 解碼結果.句準, 清單)
          /* 中止後的分母不同，不能拿部分結果污染完整緩存 */
          if (!解碼結果.句準.已中止) {
            const 時間戳 = Date.now()
            try {
              await 保存測評緩存({
                鍵,
                時間戳,
                結果: 測評結果,
                句準: 解碼結果.句準,
                清單,
              })
              設置緩存狀態({ 命中: false, 時間戳 })
            } catch {
              /* 緩存失敗不影響已經算好的結果，下次大不了再算一次 */
            }
          }
        }
      } catch (e) {
        if (序號 !== 運行序號.current) return
        設置句準錯誤(e instanceof Error ? e.message : '句準率計算失敗')
      } finally {
        if (序號 === 運行序號.current) {
          設置計算中(false)
        }
      }
    },
    [
      處理後碼表,
      待測句子,
      當量表,
      選重鍵表,
      當前語料,
      待測領域,
      當前方案,
      語料來源名,
      是nova語料,
      上傳檔名,
      語料元數據,
      發佈對比摘要,
      delta主排序,
      詞碼模式,
      有上下文,
      待測上下文,
      待測分片,
      提前狀態機,
    ]
  )

  /* 只有第一次進頁自動跑一輪：碼表可能來自 IndexedDB 的異步恢復，
     所以等它和語料都到位才觸發。之後換語料只會把按鈕點亮成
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
    const 匯出 = 生成首選結果文件(當前語料, 句準.逐句, 上傳編號, { 歸一化: 導出歸一化 })
    const 方案名 = (當前方案?.元數據?.方案名 ?? '方案').replace(/[\\/:*?"<>|]/g, '_')
    下載文本文件(`${方案名}-整句首選-${匯出.總行數}句.tsv`, 匯出.文本)
    const 校驗 = 匯出.校驗
    const 校驗文案 = 校驗.完備
      ? ` · id 校驗通過（${匯出.總行數.toLocaleString()} 個，無重複／無缺失）`
      : ` · id 校驗異常：重複 ${校驗.重複總數} 個、缺失 ${校驗.缺失總數} 個` +
        (校驗.重複編號.length > 0 ? `（重複例：${校驗.重複編號.slice(0, 3).join('、')}）` : '') +
        (校驗.缺失編號.length > 0 ? `（缺失例：${校驗.缺失編號.slice(0, 3).join('、')}）` : '')
    const 消息 =
      `已導出 ${匯出.總行數.toLocaleString()} 行` +
      (匯出.留空 > 0 ? `，其中 ${匯出.留空.toLocaleString()} 行留空（没測到或缺字）` : '') +
      (匯出.編號非數字 ? '；語料 id 不是純數字，已改用 1 起序號' : '') +
      校驗文案 +
      (導出歸一化 ? '；已套用 nova-eval 歸一化' : '；嚴格口徑（未歸一化）')
    if (校驗.完備) message.success(消息)
    else message.warning(消息)
  }, [句準, 當前語料, 上傳編號, 當前方案, 導出歸一化])

  /* 清單_json：把這一輪的碼表 / 模型 SHA-256、語料哈希、seed 與參數一起交出去 */
  const 導出清單 = useCallback(() => {
    if (!測評清單) return
    const 方案名 = (當前方案?.元數據?.方案名 ?? '方案').replace(/[\\/:*?"<>|]/g, '_')
    下載文本文件(`${方案名}-整句測評清單.json`, 序列化測評清單(測評清單))
    message.success('已導出測評清單：碼表 / 模型 SHA-256、語料哈希、seed 與全部參數')
  }, [測評清單, 當前方案])

  const 清除本機緩存 = useCallback(async () => {
    await 清除測評緩存()
    設置緩存狀態(null)
    message.success('已清除本機測評緩存；下次進頁會重新測評')
  }, [])

  /* 抓取 nova-eval 公開評測集（5736 句 / 23 領域）作爲默認語料。
     ⚠️ 數據**不入本站倉庫**——上游 LICENSE 的 MIT 只覆蓋代碼，data/ 各領域
     另有許可（3 組僅限研究、6 組許可未知），打包進來屬再分發。
     所以這裏執行時從上游 CDN 拉，頁面標明出處與許可狀態。
     重試=true 時清掉單例重新拉，並彈成功／失敗提示；進頁自動抓取保持靜默。 */
  const 載入nova語料 = useCallback(async (重試 = false) => {
    if (重試) nova語料請求 = null
    設置nova抓取中(true)
    設置語料錯誤(null)
    try {
      if (!nova語料請求) nova語料請求 = 抓取nova評測集()
      const 集 = await nova語料請求
      設置上傳句庫(集.句子)
      設置上傳領域(集.領域)
      設置上傳編號(集.編號)
      設置上傳分片(集.分片)
      設置上傳上下文(集.上下文)
      設置上傳檔名('nova-eval.tsv')
      設置是nova語料(true)
      設置結果(null)
      設置句準(null)
      設置測評清單(null)
      設置緩存狀態(null)
      運行序號.current += 1
      設置計算中(false)
      if (重試) message.success(`已載入 nova-eval 公開評測集：${nova摘要(集)}`)
    } catch (e) {
      const 説明 = e instanceof Error ? e.message : String(e)
      設置語料錯誤(説明)
      if (重試)
        message.error(`抓取 nova-eval 語料失敗：${説明}。可改用「上傳句子」手動下載後上傳。`)
    } finally {
      設置nova抓取中(false)
    }
  }, [])

  // 進頁自動抓默認語料；碼表是異步恢復的，測評等兩邊都到位才觸發
  useEffect(() => {
    void 載入nova語料()
  }, [載入nova語料])

  const 屏幕 = Grid.useBreakpoint()
  const 手機 = 屏幕.md === false
  /* 滚到下面看結果時，工具列（進度 + 停止）要還够得着 */
  const 工具列容器 = useRef<HTMLDivElement | null>(null)
  const 工具列吸頂 = useIsStuck(工具列容器)
  const 工具列可吸頂 = !手機 || 計算中

  const 簡碼指標 = 結果?.簡碼
  const 對比數據: 對比行[] = 結果
    ? 對比指標配置表.map(配置 => ({
        名稱: 配置.名稱,
        格式: 配置.格式,
        全碼值: 配置.取值(結果.全碼),
        簡碼值: 配置.取值(結果.簡碼),
        可跳轉效率: 配置.可跳轉效率,
      }))
    : []
  const 對比列 = useMemo(() => 建立對比列(手機), [手機])
  const 選重分佈列 = useMemo(() => 建立選重分佈列(手機), [手機])
  const 手指分佈列 = useMemo(() => 建立手指分佈列(手機), [手機])
  const 手指分佈數據 = useMemo<手指分佈行[]>(
    () =>
      !結果
        ? []
        : 結果.全碼.手指分佈.map((項, i) => ({
            手指: 項.手指,
            手别: 項.手别,
            全碼鍵數: 項.鍵數,
            全碼比例: 項.比例,
            簡碼鍵數: 結果.簡碼.手指分佈[i]?.鍵數 ?? 0,
            簡碼比例: 結果.簡碼.手指分佈[i]?.比例 ?? 0,
          })),
    [結果]
  )
  /* 當量表拿到了卻一個鍵對都没匹配上（碼表用的是當量表没收的鍵位）：
     這種情况整頁當量都是 0.000，必須説一句，别讓人以爲是算錯了 */
  const 當量未匹配 = !!結果 && 結果.全碼.當量鍵對數 + 結果.簡碼.當量鍵對數 === 0
  /* 擺着的結果是不是上一組參數算的：改了碼表／語料／delta 主排序但没重測時爲真 */
  const 參數已變更 =
    !!結果 &&
    上次測評參數 !== null &&
    (上次測評參數.碼表 !== 處理後碼表 ||
      上次測評參數.語料 !== 當前語料 ||
      上次測評參數.delta主排序 !== delta主排序 ||
      上次測評參數.詞碼模式 !== 詞碼模式 ||
      上次測評參數.帶上下文 !== 有上下文 ||
      上次測評參數.提前狀態機 !== 提前狀態機)

  const 詳細内容 = 句準 ? (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small" title="詳細分析">
        <div>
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
                scroll={{ x: 手機 ? 830 : 980 }}
                style={{ marginBottom: 14 }}
                columns={[
                  {
                    title: '句長',
                    dataIndex: '名稱',
                    width: 手機 ? 96 : 130,
                    fixed: 'left',
                  },
                  {
                    title: '句數',
                    dataIndex: '句數',
                    width: 手機 ? 76 : 96,
                    align: 'right',
                    render: (值: number) => 值.toLocaleString(),
                  },
                  {
                    title: '句準率',
                    dataIndex: '首準',
                    width: 手機 ? 88 : 108,
                    align: 'right',
                    render: (值: number, 行: { 句數: number }) =>
                      `${((值 / Math.max(行.句數, 1)) * 100).toFixed(2)}%`,
                  },
                  {
                    title: '字準率',
                    dataIndex: '字準率',
                    width: 手機 ? 108 : 132,
                    align: 'right',
                    render: (值: number) => `${值.toFixed(3)}%`,
                  },
                  {
                    title: '提前句',
                    dataIndex: '提前句數',
                    width: 手機 ? 86 : 104,
                    align: 'right',
                    render: (值: number) => (值 > 0 ? 值.toLocaleString() : '—'),
                  },
                  {
                    title: '錯提前',
                    dataIndex: '錯提前句數',
                    width: 手機 ? 86 : 104,
                    align: 'right',
                    render: (值: number, 行: { 提前句數: number }) =>
                      行.提前句數 > 0 ? 值.toLocaleString() : '—',
                  },
                  {
                    title: '覆蓋率',
                    dataIndex: '覆蓋率',
                    width: 手機 ? 92 : 112,
                    align: 'right',
                    render: (值: number, 行: { 提前句數: number }) =>
                      行.提前句數 > 0 ? `${值.toFixed(1)}%` : '—',
                  },
                  {
                    title: '正確前綴',
                    dataIndex: '正確前綴覆蓋率',
                    width: 手機 ? 100 : 124,
                    align: 'right',
                    render: (值: number, 行: { 提前句數: number }) =>
                      行.提前句數 > 0 ? `${值.toFixed(1)}%` : '—',
                  },
                  {
                    title: '句末殘留',
                    width: 手機 ? 130 : 160,
                    align: 'right',
                    render: (_: unknown, 行: 句準結果['句長分桶'][number]) =>
                      行.提前句數 > 0
                        ? `${行.句末未上屏鍵.toFixed(1)} 鍵 / ${行.句末未上屏字.toFixed(1)} 字`
                        : '—',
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
              <Paragraph type="secondary" style={{ marginTop: -6, marginBottom: 14, fontSize: 12 }}>
                宏平均是各領域句準率的算術平均（{句準.宏平均?.句準率.toFixed(2)}%），整體{' '}
                {句準.首準率.toFixed(2)}% 是按句數加權的；領域之間句數不等時兩者會拉開，
                差距越大説明短板越集中在少數領域。單個領域句數少時置信區間很寬，看大趨勢即可。
              </Paragraph>
            </>
          )}
          {句準.分片對照.length > 0 && (
            <>
              <div style={{ marginBottom: 10 }}>
                <Text strong style={{ fontSize: 13 }}>
                  按 split 分片
                </Text>
                <Text type="secondary" style={{ fontSize: 12, marginLeft: 10 }}>
                  nova-eval eval0–eval3 穩定性對照（各片覆蓋全部 23 個領域）
                </Text>
              </div>
              <Table
                size="small"
                rowKey="名稱"
                dataSource={句準.分片對照}
                pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }}
                tableLayout="fixed"
                style={{ marginBottom: 14 }}
                columns={建立分領域列(手機, false)}
              />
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
          {句準.搜索誤差 && (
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
                  搜索誤差
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  主解碼没排第一的句子再用{句準.搜索誤差.寬束名稱}
                  重解碼一次：救回是束寬不够剪掉了答案，未救回是模型／詞圖排序本身出錯；主指標仍按默認束計算
                </Text>
              </div>
              {句準.搜索誤差.復算句數 === 0 ? (
                <Paragraph type="secondary" style={{ fontSize: 12, margin: '0 0 10px' }}>
                  默認束的首選全部命中，没有需要寬束復算的失敗句。
                </Paragraph>
              ) : (
                <>
                  <div
                    style={{
                      display: 手機 ? 'grid' : 'flex',
                      gridTemplateColumns: '1fr 1fr',
                      flexWrap: 'wrap',
                      gap: 手機 ? 18 : 32,
                      marginBottom: 10,
                    }}
                  >
                    <數字條
                      名稱="失敗復算"
                      值={句準.搜索誤差.復算句數.toLocaleString()}
                      副="句 · 默認束首選 ≠ 原句"
                    />
                    <數字條
                      名稱="寬束救回"
                      值={句準.搜索誤差.救回句數.toLocaleString()}
                      副={`句 · 救回率 ${句準.搜索誤差.救回率.toFixed(1)}%`}
                    />
                    <數字條
                      名稱="未救回"
                      值={句準.搜索誤差.未救回句數.toLocaleString()}
                      副="句 · 模型／詞圖排序本身錯"
                    />
                    <數字條
                      名稱="寬束句準率"
                      值={`${句準.搜索誤差.寬束句準率.toFixed(2)}%`}
                      副={`主句準率 ${句準.首準率.toFixed(2)}% · ${
                        句準.搜索誤差.寬束句準率 - 句準.首準率 >= 0 ? '+' : ''
                      }${(句準.搜索誤差.寬束句準率 - 句準.首準率).toFixed(2)} pp`}
                    />
                  </div>
                  <Paragraph type="secondary" style={{ fontSize: 12, margin: '0 0 10px' }}>
                    默認束按已消費碼長逐階收窄，末桶候選池比舊版放寬；寬束用更寬的階梯重算失敗句。
                    搜尋誤差佔比高時，提升句準率要靠加寬束寬而不是改模型。
                  </Paragraph>
                </>
              )}
            </div>
          )}
          {!句準.delta表命中 && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              title="4-gram delta 表未載入，本輪没有重排對比"
              description="重排是可選增益，不影響上方句準率與按鍵指標。可刷新頁面重試。"
            />
          )}
          {句準.delta重排 && (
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
                  4-gram delta 重排
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Δ = log P4 − log P3，只重排前 {句準.delta重排.候選數}{' '}
                  候選；分母與上方主指標相同（全部解碼句），候選數 ≤ 1 的句子位次不變；
                  {測評清單?.參數.delta主排序 ? '主排序已套用 Δ 重排' : '主指標不含重排'}
                </Text>
              </div>
              {句準.delta重排.句數 === 0 && (
                <Paragraph type="secondary" style={{ fontSize: 12, margin: '0 0 10px' }}>
                  本輪没有可對比的已解碼句。
                </Paragraph>
              )}
              <div
                style={{
                  display: 手機 ? 'grid' : 'flex',
                  gridTemplateColumns: '1fr 1fr',
                  flexWrap: 'wrap',
                  gap: 手機 ? 18 : 32,
                  marginBottom: 10,
                }}
              >
                <數字條
                  名稱="重排前句準率"
                  值={`${句準.delta重排.重排前句準率.toFixed(2)}%`}
                  副={`${句準.delta重排.句數.toLocaleString()} 句`}
                />
                <數字條
                  名稱="重排後句準率"
                  值={`${句準.delta重排.重排後句準率.toFixed(2)}%`}
                  副={`${句準.delta重排.重排後句準率 - 句準.delta重排.重排前句準率 >= 0 ? '+' : ''}${(句準.delta重排.重排後句準率 - 句準.delta重排.重排前句準率).toFixed(2)} pp`}
                />
                <數字條
                  名稱="變對 / 變錯"
                  值={`${句準.delta重排.變對句數} / ${句準.delta重排.變錯句數}`}
                  副="句 · 原句位次不舒服地掉出/升入第一"
                />
                <數字條
                  名稱="delta 命中候選"
                  值={句準.delta重排.Delta命中候選數.toLocaleString()}
                  副="條 · top5 中 Δ ≠ 0 的候選（四元組缺失記 0）"
                />
              </div>
              {句準.delta重排.變動例.length > 0 && (
                <Table
                  size="small"
                  rowKey={(行, 序) => `${序}-${行.句子}`}
                  dataSource={句準.delta重排.變動例}
                  pagination={false}
                  style={{ width: 手機 ? '100%' : 640 }}
                  columns={[
                    { title: '原句', dataIndex: '句子', ellipsis: true },
                    {
                      title: '原位次',
                      dataIndex: '原位次',
                      width: 手機 ? 84 : 110,
                      align: 'right',
                    },
                    {
                      title: '新位次',
                      dataIndex: '新位次',
                      width: 手機 ? 84 : 110,
                      align: 'right',
                    },
                  ]}
                />
              )}
            </div>
          )}
          {測評清單 && (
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
                  可復現清單
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  碼表 / 模型 SHA-256、語料哈希、seed 與參數固化在 JSON 裏
                </Text>
              </div>
              <Paragraph
                type="secondary"
                style={{ marginBottom: 4, fontSize: 12, wordBreak: 'break-all' }}
              >
                碼表 SHA-256：{測評清單.碼表.SHA256}（{測評清單.碼表.哈希來源} ·{' '}
                {測評清單.碼表.字符數.toLocaleString()} 字）
              </Paragraph>
              <Paragraph
                type="secondary"
                style={{ marginBottom: 4, fontSize: 12, wordBreak: 'break-all' }}
              >
                模型 SHA-256：{測評清單.模型.SHA256 ?? '未取得（模型文件抓取失敗）'}
              </Paragraph>
              <Paragraph
                type="secondary"
                style={{ marginBottom: 0, fontSize: 12, wordBreak: 'break-all' }}
              >
                語料 #{測評清單.語料.哈希} · seed {測評清單.隨機種子}（{測評清單.隨機種子説明}
                ）· 提前上屏門檻 {測評清單.參數.提前上屏門檻} · 全語料等距抽{' '}
                {測評清單.參數.提前上屏上限.toLocaleString()} 句統計 · 鍵流 {測評清單.參數.鍵流模式}{' '}
                · 帶上下文 {測評清單.參數.帶上下文 ? '是' : '否'} · 逐鍵狀態機{' '}
                {測評清單.參數.提前狀態機 ? '開' : '關'} · 束寬 {測評清單.參數.束寬.名稱}
              </Paragraph>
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
                            <div>{行.候選外 ? '候選外' : `第 ${行.名次}`}</div>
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
                        render: (_: unknown, 行: 句準結果['錯例'][number]) =>
                          行.候選外 ? '候選外' : 行.名次,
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
        </div>
      </Card>
    </Space>
  ) : (
    <Card size="small" title="詳細分析">
      <Text type="secondary">
        {計算中
          ? '整句解碼中…（全量語料，可隨時停止）'
          : '測評後在此顯示逐字首選基線、句長分桶、分領域、當量分解、4-gram delta 重排與錯例'}
      </Text>
    </Card>
  )

  const 選重與手指内容 =
    簡碼指標 && 結果 ? (
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        <Card size="small" title="選重分佈與手指負擔">
          {/* 選重次數分佈：上表只有「率」，這裏看得出重碼是集中在二選還是尾部 */}
          <div style={{ marginTop: 0 }}>
            <Text strong style={{ fontSize: 13 }}>
              選重次數分佈
            </Text>
            <Paragraph type="secondary" style={{ margin: '4px 0 8px', fontSize: 12 }}>
              每句選重次數 P50 / P90 / P99：全碼 {簡碼指標.選重分佈.每句分位.p50} /{' '}
              {簡碼指標.選重分佈.每句分位.p90} / {簡碼指標.選重分佈.每句分位.p99} 次；簡碼{' '}
              {結果.簡碼.選重分佈.每句分位.p50} / {結果.簡碼.選重分佈.每句分位.p90} /{' '}
              {結果.簡碼.選重分佈.每句分位.p99} 次。次數 = 候選位次 − 1，0 即首選免選重；
              分位按每句實際合計精確計算（不受下方直方圖 5+ 桶截斷），直方圖只作分佈展示。
            </Paragraph>
            <Text type="secondary" style={{ fontSize: 12 }}>
              按編碼單元（字／詞）
            </Text>
            <Table
              rowKey="標籤"
              size="small"
              bordered
              tableLayout="fixed"
              pagination={false}
              style={{ marginTop: 4, marginBottom: 12 }}
              columns={選重分佈列}
              dataSource={建立選重分佈數據(結果.全碼.選重分佈.單元, 結果.簡碼.選重分佈.單元)}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              按整句合計
            </Text>
            <Table
              rowKey="標籤"
              size="small"
              bordered
              tableLayout="fixed"
              pagination={false}
              style={{ marginTop: 4 }}
              columns={選重分佈列}
              dataSource={建立選重分佈數據(結果.全碼.選重分佈.每句, 結果.簡碼.選重分佈.每句)}
            />
          </div>

          {/* 手指分佈：九根手指逐一根列出，左右手均衡另起一行（越高越均衡） */}
          <div style={{ marginTop: 18 }}>
            <Text strong style={{ fontSize: 13 }}>
              手指分佈 / 鍵法
            </Text>
            <Paragraph type="secondary" style={{ margin: '4px 0 8px', fontSize: 12 }}>
              按本輪真實鍵流統計（編碼鍵 + 選重鍵，上屏空格不計）。左右手均衡 = 100 − |左−右| /
              (左+右) × 100，越高越均衡；拇指另計，不進分子分母。
            </Paragraph>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, marginBottom: 8 }}>
              <Text style={{ fontSize: 12 }}>
                全碼 左 {結果.全碼.手别.左手比例.toFixed(1)}% / 右{' '}
                {結果.全碼.手别.右手比例.toFixed(1)}% · 均衡{' '}
                <strong>{結果.全碼.手别.均衡度.toFixed(2)}</strong>
              </Text>
              <Text style={{ fontSize: 12 }}>
                簡碼 左 {結果.簡碼.手别.左手比例.toFixed(1)}% / 右{' '}
                {結果.簡碼.手别.右手比例.toFixed(1)}% · 均衡{' '}
                <strong>{結果.簡碼.手别.均衡度.toFixed(2)}</strong>
              </Text>
            </div>
            <Table
              rowKey="手指"
              size="small"
              bordered
              tableLayout="fixed"
              pagination={false}
              columns={手指分佈列}
              dataSource={手指分佈數據}
            />
          </div>
        </Card>
      </Space>
    ) : null

  const 概覽内容 = 簡碼指標 && 結果 && (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      {(當量缺失 || 當量未匹配) && (
        <Alert
          type="warning"
          showIcon
          title={當量缺失 ? '當量表没有載入' : '當量表與碼表鍵位不匹配'}
          description={
            當量缺失
              ? '速度和當量相關的數值會顯示 0.000；按鍵、選重、句準率等指標不受影響。刷新頁面可重試。'
              : '本輪一個鍵對都没在當量表裏查到，故當量全是 0.000。當量表只有半形小寫鍵位（a–z、0–9 與 ; = [ ] , . / - _），若碼表用了其他鍵位，換成標準鍵位再測。'
          }
        />
      )}

      <Card size="small" title="句準率（整句逐字全碼連打）">
        {句準錯誤 && <Alert type="error" showIcon style={{ marginBottom: 12 }} title={句準錯誤} />}
        {!句準 && !句準錯誤 && (
          <Text type="secondary">
            {計算中 ? '整句解碼中…（全量語料，可隨時停止）' : '測評後在此顯示句準率與錯例'}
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
              <Space size={6}>
                <Switch size="small" checked={導出歸一化} onChange={設置導出歸一化} />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  nova-eval 歸一化導出（其它→其他、她它→他、地得→的；默認關＝嚴格）
                </Text>
              </Space>
              <Text type="secondary" style={{ fontSize: 12 }}>
                每行「id + TAB +
                首選」，整份語料都導出；空白（含全角空格）始終清除，没測到或缺字留空
              </Text>
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={導出首選}
                disabled={!句準.逐句}
              >
                導出首選結果
              </Button>
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={導出清單}
                disabled={!測評清單}
              >
                導出測評清單
              </Button>
            </div>
            {測評清單 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  flexWrap: 'wrap',
                  gap: '4px 12px',
                  marginTop: -6,
                  marginBottom: 12,
                }}
              >
                <Text type="secondary" style={{ fontSize: 12 }}>
                  可復現清單
                </Text>
                <Text style={{ fontSize: 12, wordBreak: 'break-all' }}>
                  {測評清單摘要(測評清單)}
                </Text>
              </div>
            )}
            {/* 用 flex 而非 Space：Space 是 inline-flex，後面的「没有錯例」文字會接在同一行 */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32, marginBottom: 14 }}>
              <數字條
                名稱="可編碼句準率"
                值={`${句準.首準率.toFixed(2)}%`}
                副={`95% CI ${句準.置信區間[0].toFixed(1)}–${句準.置信區間[1].toFixed(1)}%`}
              />
              <數字條
                名稱="嚴格句準率"
                值={`${句準.嚴格句準率.toFixed(2)}%`}
                副={`缺字句計失敗 · 95% CI ${句準.嚴格置信區間[0].toFixed(1)}–${句準.嚴格置信區間[1].toFixed(1)}%`}
              />
              <數字條
                名稱="字準率"
                值={`${句準.字準率.toFixed(3)}%`}
                副={`錯 ${句準.錯字數.toLocaleString()} / ${句準.字總數.toLocaleString()} 字`}
              />
              <數字條
                名稱="嚴格字準率"
                值={`${句準.嚴格字準率.toFixed(3)}%`}
                副={`缺字句全錯 · ${句準.嚴格錯字數.toLocaleString()} / ${句準.嚴格字總數.toLocaleString()} 字`}
              />
              <數字條
                名稱="候選内平均名次"
                值={句準.候選内平均名次.toFixed(2)}
                副={`top${候選上限} 外 ${句準.候選外.句數.toLocaleString()} 句（${句準.候選外.比例.toFixed(2)}%）· top10 外 ${(() => {
                  const 項 = 句準.名次分布.find(項 => 項.k === 10)
                  return 項 ? (句準.句數 - 項.句數).toLocaleString() : '—'
                })()} 句`}
              />
              <數字條 名稱="解碼句" 值={句準.句數.toLocaleString()} />
              <數字條
                名稱="解碼缺字"
                值={句準.缺字句.toLocaleString()}
                副={`佔 ${句準.總句數 > 0 ? ((句準.缺字句 / 句準.總句數) * 100).toFixed(2) : '0.00'}% · 共 ${句準.總句數.toLocaleString()} 句`}
              />
            </div>
            {句準.缺字原因.length > 0 && (
              <div style={{ marginBottom: 14, fontSize: 12 }}>
                <Text type="secondary">缺字原因樣本（計入嚴格句準率分母，最多 20 條）：</Text>{' '}
                <Text style={{ fontSize: 12 }}>
                  {(缺字原因展開 ? 句準.缺字原因 : 句準.缺字原因.slice(0, 3)).join('；')}
                </Text>
                {句準.缺字原因.length > 3 && (
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: '0 4px' }}
                    onClick={() => 設置缺字原因展開(值 => !值)}
                  >
                    {缺字原因展開 ? '收起' : `查看全部 ${句準.缺字原因.length} 條`}
                  </Button>
                )}
              </div>
            )}
            {句準.搜索誤差 && 句準.搜索誤差.復算句數 > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  flexWrap: 'wrap',
                  gap: '4px 14px',
                  marginTop: -4,
                  marginBottom: 14,
                }}
              >
                <Text type="secondary" style={{ fontSize: 12 }}>
                  搜索誤差
                </Text>
                <Text style={{ fontSize: 13 }}>
                  失敗復算 {句準.搜索誤差.復算句數.toLocaleString()} 句 · 寬束救回{' '}
                  <strong>{句準.搜索誤差.救回句數.toLocaleString()}</strong> 句（
                  {句準.搜索誤差.救回率.toFixed(1)}%）· 寬束句準率{' '}
                  <strong>{句準.搜索誤差.寬束句準率.toFixed(2)}%</strong>
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  詳見「詳細分析」頁籤
                </Text>
              </div>
            )}
            {/* 提前上屏：首屏直接給關鍵指標，不再在「展開詳細分析」裏重複一份 */}
            {句準.提前上屏 && (
              <div
                style={{
                  display: 手機 ? 'grid' : 'flex',
                  gridTemplateColumns: 手機 ? '1fr 1fr' : undefined,
                  flexWrap: 手機 ? undefined : 'wrap',
                  gap: 手機 ? 12 : 32,
                  alignItems: 'flex-start',
                  marginBottom: 14,
                  padding: '10px 12px',
                  background: 'rgba(127,127,127,0.06)',
                  borderRadius: 6,
                }}
              >
                {句準.提前上屏 && (
                  <>
                    <數字條
                      名稱="覆蓋率"
                      值={`${句準.提前上屏.覆蓋率.toFixed(1)}%`}
                      副={`上屏 ${句準.提前上屏.上屏字數.toLocaleString()} / ${句準.提前上屏.字總數.toLocaleString()} 字`}
                    />
                    <數字條
                      名稱="上屏準確"
                      值={`${句準.提前上屏.上屏準確率.toFixed(3)}%`}
                      副={`錯 ${句準.提前上屏.錯上屏字數.toLocaleString()} 字`}
                    />
                    <數字條
                      名稱="上屏次數"
                      值={句準.提前上屏.次數均.toFixed(2)}
                      副="次 / 句 · 前綴置信够就當場提交"
                    />
                    <數字條
                      名稱="殘留碼長"
                      值={`${句準.提前上屏.殘留均.toFixed(2)} 鍵`}
                      副={`句末留給空格 · 覆蓋 ${句準.提前上屏.覆蓋率.toFixed(1)}%`}
                    />
                    <數字條
                      名稱="錯提前上屏"
                      值={`${句準.提前上屏.錯提前句數} 句`}
                      副={`${句準.提前上屏.錯提前事件} 事件（含級聯）`}
                    />
                    <數字條
                      名稱="正確前綴覆蓋"
                      值={`${句準.提前上屏.正確前綴覆蓋率.toFixed(2)}%`}
                      副={`錯字之後不再計入 · ${句準.提前上屏.正確前綴字數.toLocaleString()} 字`}
                    />
                    <數字條
                      名稱="全程未上屏"
                      值={`${句準.提前上屏.全程未上屏鍵均.toFixed(2)} 鍵`}
                      副={`${句準.提前上屏.全程未上屏字均.toFixed(2)} 字 / 鍵 · 按鍵加權`}
                    />
                    <數字條
                      名稱="句末未上屏字"
                      值={`${句準.提前上屏.句末未上屏字均.toFixed(2)} 字`}
                      副={`p50 ${句準.提前上屏.未上屏鍵分位.p50} / p90 ${句準.提前上屏.未上屏鍵分位.p90} / p99 ${句準.提前上屏.未上屏鍵分位.p99} 鍵`}
                    />
                  </>
                )}
              </div>
            )}
            {/* 逐鍵狀態機口徑（Hime auto_commit.rs）：與一次性口徑並列，不覆蓋原數字 */}
            {句準.提前上屏狀態機 && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '4px 24px',
                  alignItems: 'flex-start',
                  marginBottom: 14,
                  padding: '10px 12px',
                  background: 'rgba(127,127,127,0.04)',
                  borderRadius: 6,
                  border: '1px dashed rgba(127,127,127,0.35)',
                }}
              >
                <Text strong style={{ fontSize: 12, flexBasis: '100%' }}>
                  逐鍵狀態機提前上屏 · Hime auto_commit.rs（{' '}
                  {句準.提前上屏狀態機.句數.toLocaleString()} 句抽樣）
                </Text>
                <數字條
                  名稱="狀態機覆蓋率"
                  值={`${句準.提前上屏狀態機.覆蓋率.toFixed(1)}%`}
                  副={`上屏 ${句準.提前上屏狀態機.上屏字數.toLocaleString()} / ${句準.提前上屏狀態機.字總數.toLocaleString()} 字`}
                />
                <數字條
                  名稱="上屏準確"
                  值={`${句準.提前上屏狀態機.上屏準確率.toFixed(3)}%`}
                  副={`錯提前 ${句準.提前上屏狀態機.錯提前句數} 句 / ${句準.提前上屏狀態機.錯提前事件} 事件`}
                />
                <數字條
                  名稱="正確前綴覆蓋"
                  值={`${句準.提前上屏狀態機.正確前綴覆蓋率.toFixed(2)}%`}
                  副={`${句準.提前上屏狀態機.正確前綴字數.toLocaleString()} 字`}
                />
                <數字條
                  名稱="提交次數"
                  值={句準.提前上屏狀態機.次數均.toFixed(2)}
                  副="次 / 句 · 3 代證據或 2 次強確認"
                />
                <數字條
                  名稱="句末殘留"
                  值={`${句準.提前上屏狀態機.末鍵均.toFixed(2)} 鍵`}
                  副={`${句準.提前上屏狀態機.末字均.toFixed(2)} 字 · p50 ${句準.提前上屏狀態機.未上屏鍵分位.p50} / p90 ${句準.提前上屏狀態機.未上屏鍵分位.p90} 鍵`}
                />
              </div>
            )}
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
            <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: 12 }}>
              句準率按虎符萬句口徑，逐字首選按 AutoRime 跟打口徑（詳見「詳細分析」頁籤）。
              置信區間按句數計；字準率爲 micro 口徑（總錯字 ÷
              總字數），另列「嚴格字準率」把缺字句按全句皆錯計入分母，對齊
              nova-eval.score。當量取本輪鍵流，
              與「速度當量」頁的字頻加權口徑不同，不可互換。提前上屏份額在束截斷時按保留質量比例保守折減，
              截斷丢掉的候選質量計入分母。句準取候選菜單首選（對應 nova-eval replay 的 --final
              menu），與真正按空格上屏的 --final commit 口徑不同；nova-eval 官方 83.0% 爲帶 context
              列的結果，可開「帶上下文測評」對齊。
            </Paragraph>
          </>
        )}
      </Card>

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
        <Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 12 }}>
          帶連結的碼長類指標（每字按鍵、每字碼長、每句按鍵）可跳到
          <Link to="/analysis?tab=efficiency" style={{ color: '#1d756b', margin: '0 4px' }}>
            分析 → 簡碼效率
          </Link>
          ，對照不同簡碼數量下的加權碼長。每字按鍵 = 編碼鍵 + 選重鍵 + 上屏鍵；
          滿碼首選按自動上屏處理，不計上屏鍵（碼表以 `_`
          結尾時才計上屏鍵）。「選重率」按需要選重的編碼單元數計（每單元至多 1）。
        </Paragraph>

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
          句準率只有全碼口徑；句準卡的「解碼句」可能比這裏的「參與統計」多幾句——這張表兩套碼表任一缺字就整句跳過。
        </Paragraph>
      </Card>
    </Space>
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
          落鍵順不順手（連擊分析），一頁看完；字根差手感診斷在「分析 → 字根手感」。
        </Paragraph>
      </div>

      {!處理後碼表 && (
        <Alert
          type="warning"
          showIcon
          title="尚未載入碼表"
          description="整句測評需要方案的單字碼表（方案附帶詞語碼表時按詞編碼，没有則逐字編碼）。請先到「碼表處理」頁上傳碼表或恢復當前方案。"
        />
      )}

      {語料錯誤 && (
        <Alert
          type="error"
          showIcon
          title="默認語料抓取失敗"
          description={`${語料錯誤}。可點工具列的「重新抓取 nova-eval」重試，或「上傳句子」手動載入。`}
        />
      )}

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
                nova抓取中 && <Text type="secondary">抓取中…</Text>
              )}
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
                    let 分片: string[] | null = null
                    let 上下文: string[] | null = null
                    let 提示: string
                    if (標註) {
                      句子 = 標註.句子
                      領域 = 標註.領域
                      編號 = 標註.編號
                      分片 = 標註.分片
                      上下文 = 標註.上下文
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
                    設置上傳分片(分片)
                    設置上傳上下文(上下文)
                    設置上傳檔名(file.name)
                    設置結果(null)
                    設置句準(null)
                    設置測評清單(null)
                    設置緩存狀態(null)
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
              {/* nova-eval 公開集是默認語料：執行時從上游 CDN 拉，數據不入本站倉庫 */}
              <Button
                icon={<CloudDownloadOutlined />}
                onClick={() => void 載入nova語料(true)}
                loading={nova抓取中}
              >
                重新抓取 nova-eval
              </Button>
            </Space>

            <Space size={14} wrap>
              {計算中 && <DecodeProgress 設置器={進度設置器} />}
              <Button
                type="primary"
                icon={<ReloadOutlined />}
                onClick={() => void 執行測評()}
                loading={計算中}
                disabled={!處理後碼表 || 待測句子.length === 0}
              >
                {緩存狀態?.命中 && !參數已變更
                  ? '使用緩存結果'
                  : 參數已變更
                    ? '重新測評'
                    : '開始測評'}
              </Button>
              {!!句準 && !計算中 && (
                <Button
                  icon={<ReloadOutlined />}
                  onClick={() => void 執行測評(true)}
                  disabled={!處理後碼表 || 待測句子.length === 0}
                >
                  強制重測
                </Button>
              )}
              {/* 幾萬句要跑幾分鐘，以前只能刷新頁面——而刷新又會清掉碼表 */}
              {計算中 && (
                <Button
                  danger
                  icon={<StopOutlined />}
                  onClick={() => {
                    中止標記.current = true
                    中止Worker()
                  }}
                >
                  停止
                </Button>
              )}
              <Space size={6}>
                <Switch
                  size="small"
                  checked={delta主排序}
                  onChange={設置delta主排序}
                  disabled={計算中}
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Δ 重排套用到主排序（實驗，改後需重新測評）
                </Text>
              </Space>
            </Space>
            {/* 上游對齊口徑：默認逐字全碼、不帶上下文、一次性提前上屏；
                三項均可切換並與原口徑並列對照，改後需重新測評 */}
            <div
              style={{
                flexBasis: '100%',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '8px 20px',
                alignItems: 'center',
              }}
            >
              <Space size={6}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  鍵流模式
                </Text>
                <Segmented
                  size="small"
                  options={['逐字全碼', '最長匹配詞碼']}
                  value={詞碼模式 ? '最長匹配詞碼' : '逐字全碼'}
                  onChange={值 => 設置詞碼模式(值 === '最長匹配詞碼')}
                  disabled={計算中}
                />
                <Text type="secondary" style={{ fontSize: 11 }}>
                  Hime sentence_keys（≤8 字詞碼）
                </Text>
              </Space>
              <Space size={6}>
                <Switch
                  size="small"
                  checked={有上下文}
                  onChange={設置帶上下文}
                  disabled={計算中 || !待測上下文?.some(文 => 文)}
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  帶上下文測評（nova-eval context 列）
                </Text>
              </Space>
              <Space size={6}>
                <Switch
                  size="small"
                  checked={提前狀態機}
                  onChange={設置提前狀態機}
                  disabled={計算中}
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  逐鍵提前上屏（Hime 狀態機，抽樣 {提前狀態機默認上限} 句）
                </Text>
              </Space>
            </div>
            {語料元數據 && (
              <Text type="secondary" style={{ flexBasis: '100%', fontSize: 12 }}>
                語料：{語料元數據摘要(語料元數據)}
              </Text>
            )}
            {緩存狀態 && !計算中 && !參數已變更 && (
              <div style={{ flexBasis: '100%', fontSize: 12 }}>
                <Text type="secondary">
                  {緩存狀態.命中 ? '已命中本機測評緩存' : '本輪結果已存入本機緩存'} ·{' '}
                  {new Date(緩存狀態.時間戳).toLocaleString('zh-CN', { hour12: false })}
                </Text>
                <Button
                  type="link"
                  size="small"
                  style={{ padding: '0 6px' }}
                  onClick={() => void 清除本機緩存()}
                >
                  清除緩存
                </Button>
              </div>
            )}
            {/* 上傳的純文字語料没有領域標籤，「按領域」不會出現——説清從哪裏拿 */}
            {上傳句庫 && !上傳領域 && !是nova語料 && (
              <Text type="secondary" style={{ flexBasis: '100%', fontSize: 12 }}>
                這份語料没有領域標籤，看不到「按領域」統計；點「重新抓取 nova-eval」可換回 23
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

      {上傳領域 && !是nova語料 && (
        <Alert
          type="info"
          showIcon
          title="已識别帶標籤的評測語料（TSV）"
          description="id 與領域標籤原樣保留，導出的結果可與原表逐行對號；zrm / pinyin / context 忽略。語料許可歸原作者，本頁不在本機以外保存。"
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
            { key: '詳細', label: '詳細分析', children: 詳細内容 },
            { key: '選重', label: '選重與手指', children: 選重與手指内容 },
            {
              key: '連擊',
              label: '連擊分析',
              children: (
                <Card size="small">
                  <BigramAnalysisPanel />
                </Card>
              ),
            },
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

export default SentenceEvaluationPage
