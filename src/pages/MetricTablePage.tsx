import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CopyOutlined,
  InfoCircleOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import type { TableColumnsType } from 'antd'
import {
  Alert,
  Button,
  Card,
  Empty,
  message,
  Modal,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd'
import { useAtom, useAtomValue } from 'jotai'
import { useEffect, useMemo, useState } from 'react'
import { 當前字頻表類型原子狀態, type 字頻表類型 } from '@/atoms/charFrequency'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 當量表服務實例 } from '@/services/equivTableService'
import {
  計算分層指標表,
  推導詞語全碼表,
  生成當量明細,
  生成指標明細,
  手感指標列表,
  type 分層指標快照,
  type 分層指標表,
  type 指標表類型,
  type 手感指標,
} from '@/services/metricTableService'
import { 默認選重鍵表 } from '@/types/scheme'
import { 加載JSON數據文件, dataLoaders } from '@/utils/data-loader'

const 表類型列表: 指標表類型[] = ['一字全碼', '多字全碼', '一字簡碼']
const 字頻類型列表: 字頻表類型[] = [
  '北語簡體字頻',
  '知乎簡體字頻',
  '臺標繁體字頻',
  '古籍繁體字頻',
  '繁簡聯合字頻',
]

const 字頻文件: Record<字頻表類型, string> = {
  北語簡體字頻: 'charAbsoluteFrequencySC.json',
  知乎簡體字頻: 'charAbsoluteFrequencyZhihu.json',
  臺標繁體字頻: 'charAbsoluteFrequencyTC.json',
  古籍繁體字頻: 'charAbsoluteFrequencyGuji.json',
  繁簡聯合字頻: 'charAbsoluteFrequencySC.json',
}

type 數據口徑 = 'chai' | 'builtin'

function 歸一化頻數(頻數: Record<string, number>): Record<string, number> {
  const 總頻數 = Object.values(頻數).reduce((和, 值) => 和 + 值, 0)
  if (總頻數 <= 0) return {}
  const 頻率: Record<string, number> = {}
  for (const [文本, 值] of Object.entries(頻數)) 頻率[文本] = 值 / 總頻數
  return 頻率
}

/** chai 詞典按字符數切分單字與多字詞，值爲原始絶對頻數 */
function 拆分chai詞典(詞典: Record<string, number>): {
  單字: Record<string, number>
  多字: Record<string, number>
} {
  const 單字: Record<string, number> = {}
  const 多字: Record<string, number> = {}
  for (const [文本, 頻數] of Object.entries(詞典)) {
    if ([...文本].length === 1) 單字[文本] = 頻數
    else 多字[文本] = 頻數
  }
  return { 單字, 多字 }
}

function 百分比(值: number): string {
  return `${(值 * 100).toFixed(2)}%`
}

function 數值(值: number | null): string {
  return 值 === null ? '—' : 值.toFixed(3)
}

interface 明細狀態 {
  表: 分層指標表
  層級: string
  分組: '效率' | '離散' | '手感' | '當量'
  子列?: number | 手感指標
}

interface 明細行 {
  文本: string
  編碼: string
  頻率: number
  碼長?: number
  選重位次?: number
  首選文本?: string
  手感類别?: string[]
  鍵對?: string
  當量?: number
}

function 取明細行(明細: 明細狀態): 明細行[] {
  if (明細.分組 === '當量') return 生成當量明細(明細.表, 明細.層級)
  if (明細.子列 === undefined) return []
  return 生成指標明細(明細.表, 明細.層級, 明細.分組, 明細.子列).map(項 => ({
    文本: 項.文本,
    編碼: 項.編碼,
    頻率: 項.頻率,
    碼長: 項.碼長,
    選重位次: 項.選重位次,
    首選文本: 項.首選文本,
    手感類别: 項.手感類别,
  }))
}

async function 複製到剪貼板(文本: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(文本)
  } catch {
    const 文本框 = document.createElement('textarea')
    文本框.value = 文本
    文本框.style.position = 'fixed'
    文本框.style.opacity = '0'
    document.body.appendChild(文本框)
    文本框.select()
    const 成功 = document.execCommand('copy')
    文本框.remove()
    if (!成功) throw new Error('copy failed')
  }
}

function 明細標題(明細: 明細狀態): string {
  const 子列 =
    明細.子列 === undefined || 明細.子列 === 0
      ? '全部'
      : `${明細.子列}${明細.分組 === '效率' || 明細.分組 === '離散' ? ' 键' : ''}`
  return `${明細.表.類型} · ${明細.層級} · ${明細.分組}${子列 ? ` · ${子列}` : ''}`
}

const 明細列: TableColumnsType<明細行> = [
  { title: '字词', dataIndex: '文本', width: 120, fixed: 'left' },
  { title: '编码', dataIndex: '編碼', width: 140 },
  { title: '频率', dataIndex: '頻率', width: 110, render: 值 => Number(值).toFixed(6) },
  { title: '码长', dataIndex: '碼長', width: 80 },
  { title: '选重位次', dataIndex: '選重位次', width: 100 },
  { title: '首选', dataIndex: '首選文本', width: 100 },
  {
    title: '手感',
    dataIndex: '手感類别',
    width: 220,
    render: (值: string[] | undefined) => (值 ?? []).map(項 => <Tag key={項}>{項}</Tag>),
  },
  { title: '键对', dataIndex: '鍵對', width: 80 },
  {
    title: '当量',
    dataIndex: '當量',
    width: 90,
    render: 值 => (值 === undefined ? '—' : Number(值).toFixed(3)),
  },
]

interface MetricTableCardProps {
  表: 分層指標表
  索引: number
  總數: number
  onDetail: (明細: 明細狀態) => void
  onMove: (方向: -1 | 1) => void
}

function MetricTableCard({ 表, 索引, 總數, onDetail, onMove }: MetricTableCardProps) {
  const 列 = useMemo<TableColumnsType<分層指標快照>>(() => {
    const 效率列: TableColumnsType<分層指標快照> = []
    const 離散列: TableColumnsType<分層指標快照> = []
    const 手感列: TableColumnsType<分層指標快照> = []

    for (let 碼長 = 1; 碼長 <= 表.最大碼長; 碼長++) {
      const 有效率 = 表.層級.some(行 => (行.效率數量[碼長 - 1] ?? 0) > 0)
      if (有效率) {
        效率列.push({
          title: `${碼長} 键`,
          width: 78,
          align: 'right',
          onCell: 行 => ({
            onClick: () => onDetail({ 表, 層級: 行.名稱, 分組: '效率', 子列: 碼長 }),
            style: { cursor: 'pointer' },
          }),
          render: (_, 行) =>
            行.名稱 === '加權' ? 百分比(行.效率占比[碼長 - 1] ?? 0) : (行.效率數量[碼長 - 1] ?? 0),
        })
      }
      const 有效離散 = 表.層級.some(行 => (行.離散數量[碼長 - 1] ?? 0) > 0)
      if (有效離散) {
        離散列.push({
          title: `${碼長} 键`,
          width: 78,
          align: 'right',
          onCell: 行 => ({
            onClick: () => onDetail({ 表, 層級: 行.名稱, 分組: '離散', 子列: 碼長 }),
            style: { cursor: 'pointer' },
          }),
          render: (_, 行) =>
            行.名稱 === '加權' ? 百分比(行.離散占比[碼長 - 1] ?? 0) : (行.離散數量[碼長 - 1] ?? 0),
        })
      }
    }

    for (const 指標 of 手感指標列表) {
      const 有效 = 表.層級.some(行 => (行.手感次數[指標] ?? 0) > 0)
      if (!有效) continue
      手感列.push({
        title: 指標,
        width: 82,
        align: 'right',
        onCell: 行 => ({
          onClick: () => onDetail({ 表, 層級: 行.名稱, 分組: '手感', 子列: 指標 }),
          style: { cursor: 'pointer' },
        }),
        render: (_, 行) =>
          行.名稱 === '加權' ? 百分比(行.手感占比[指標] ?? 0) : (行.手感次數[指標] ?? 0),
      })
    }

    return [
      { title: '层级', dataIndex: '名稱', width: 92, fixed: 'left' },
      {
        title: '效率',
        children: [
          ...效率列,
          {
            title: '合计',
            width: 92,
            align: 'right',
            onCell: 行 => ({
              onClick: () => onDetail({ 表, 層級: 行.名稱, 分組: '離散', 子列: 0 }),
              style: { cursor: 'pointer' },
            }),
            // 与原版一致：效率组末尾「合计」即离散总体选重
            render: (_, 行) => (行.名稱 === '加權' ? 百分比(行.選重率) : 行.選重詞數),
          },
        ],
      },
      {
        title: '离散',
        children: [...離散列],
      },
      {
        title: '手感',
        children: [
          {
            title: '当量',
            width: 92,
            align: 'right',
            onCell: 行 => ({
              onClick: () => onDetail({ 表, 層級: 行.名稱, 分組: '當量' }),
              style: { cursor: 'pointer' },
            }),
            render: (_, 行) => 數值(行.當量),
          },
          ...手感列,
        ],
      },
    ]
  }, [表, onDetail])

  const 無數據 = 表.層級.every(行 => 行.數量 === 0)

  return (
    <Card
      size="small"
      title={
        <Space size={4}>
          <Typography.Text strong>{表.類型}</Typography.Text>
          <Button
            type="text"
            size="small"
            icon={<ArrowUpOutlined />}
            title="上移"
            aria-label={`上移${表.類型}`}
            disabled={索引 === 0}
            onClick={() => onMove(-1)}
          />
          <Button
            type="text"
            size="small"
            icon={<ArrowDownOutlined />}
            title="下移"
            aria-label={`下移${表.類型}`}
            disabled={索引 === 總數 - 1}
            onClick={() => onMove(1)}
          />
        </Space>
      }
      extra={<Typography.Text type="secondary">点击数值查看明细</Typography.Text>}
    >
      {無數據 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={`当前码表无${表.類型 === '多字全碼' ? '词码' : '对应编码'}，载入含${表.類型 === '多字全碼' ? '词码' : '简码'}的方案后可见数据`}
        />
      ) : (
        <Table<分層指標快照>
          size="small"
          bordered
          pagination={false}
          scroll={{ x: 'max-content' }}
          columns={列}
          dataSource={表.層級}
          rowKey="名稱"
        />
      )}
    </Card>
  )
}

export default function MetricTablePage() {
  const 碼表 = useAtomValue(碼表原子狀態)
  const 當前方案 = useAtomValue(當前方案原子狀態)
  const [當前字頻類型, 設置當前字頻類型] = useAtom(當前字頻表類型原子狀態)
  const [口徑, 設置口徑] = useState<數據口徑>('chai')
  const [字頻, 設置字頻] = useState<Record<string, number>>({})
  const [詞頻, 設置詞頻] = useState<Record<string, number>>({})
  const [當量表, 設置當量表] = useState<Record<string, number>>({})
  const [加載中, 設置加載中] = useState(true)
  const [錯誤, 設置錯誤] = useState<string | null>(null)
  const [重試序, 設置重試序] = useState(0)
  const [顯示類型, 設置顯示類型] = useState<指標表類型[]>(表類型列表)
  const [明細, 設置明細] = useState<明細狀態 | null>(null)

  const 選重鍵表 = 當前方案?.方案參數?.選重鍵表 ?? 默認選重鍵表

  useEffect(() => {
    let 取消 = false
    設置加載中(true)
    設置錯誤(null)
    ;(async () => {
      try {
        if (口徑 === 'chai') {
          const [詞典, 當量數據] = await Promise.all([
            加載JSON數據文件<Record<string, number>>('chai-dictionary.json'),
            加載JSON數據文件<Record<string, number>>('chai-equivalence.json'),
          ])
          if (取消) return
          const { 單字, 多字 } = 拆分chai詞典(詞典)
          設置字頻(歸一化頻數(單字))
          設置詞頻(歸一化頻數(多字))
          設置當量表(當量數據)
        } else {
          const [字頻文件數據, 詞頻文件數據, 當量數據] = await Promise.all([
            加載JSON數據文件<Record<string, number>>(字頻文件[當前字頻類型]),
            dataLoaders.wordAbsoluteFrequencySC() as Promise<Record<string, number>>,
            當量表服務實例.加載當量表(),
          ])
          if (取消) return
          設置字頻(歸一化頻數(字頻文件數據))
          設置詞頻(歸一化頻數(詞頻文件數據))
          設置當量表(當量數據)
        }
      } catch (錯誤信息) {
        if (!取消) 設置錯誤(錯誤信息 instanceof Error ? 錯誤信息.message : '數據加載失敗')
      } finally {
        if (!取消) 設置加載中(false)
      }
    })()
    return () => {
      取消 = true
    }
  }, [當前字頻類型, 口徑, 重試序])

  const 表們 = useMemo(() => {
    if (!碼表 || 加載中 || Object.keys(字頻).length === 0) return [] as 分層指標表[]
    const 詞碼表 =
      碼表.詞語全碼加選重鍵表 && 碼表.詞語全碼加選重鍵表.size > 0
        ? 碼表.詞語全碼加選重鍵表
        : 推導詞語全碼表(碼表.全碼加選重鍵表, 詞頻)
    return 顯示類型.map(類型 => {
      if (類型 === '多字全碼') {
        return 計算分層指標表({ 類型, 碼表: 詞碼表, 字頻: 詞頻, 當量表, 選重鍵表 })
      }
      return 計算分層指標表({
        類型,
        碼表: 類型 === '一字全碼' ? 碼表.全碼加選重鍵表 : 碼表.簡碼加選重鍵表,
        字頻,
        當量表,
        選重鍵表,
      })
    })
  }, [碼表, 加載中, 字頻, 詞頻, 當量表, 選重鍵表, 顯示類型])

  const 移動表 = (類型: 指標表類型, 方向: -1 | 1) => {
    設置顯示類型(當前 => {
      const 索引 = 當前.indexOf(類型)
      const 目標 = 索引 + 方向
      if (索引 < 0 || 目標 < 0 || 目標 >= 當前.length) return 當前
      const 下一個 = [...當前]
      ;[下一個[索引], 下一個[目標]] = [下一個[目標]!, 下一個[索引]!]
      return 下一個
    })
  }

  const 明細行 = useMemo(() => (明細 ? 取明細行(明細) : []), [明細])

  const 打開明細 = (下一個: 明細狀態) => 設置明細(下一個)

  const 複製明細 = async () => {
    if (!明細) return
    const 表頭 =
      明細.分組 === '當量'
        ? ['字詞', '編碼', '頻率', '鍵對', '當量']
        : ['字詞', '編碼', '頻率', '碼長', '選重位次', '首選', '手感']
    const 行們 = 明細行.map(行 =>
      明細.分組 === '當量'
        ? [行.文本, 行.編碼, 行.頻率, 行.鍵對, 行.當量]
        : [行.文本, 行.編碼, 行.頻率, 行.碼長, 行.選重位次, 行.首選文本, 行.手感類别?.join('/')]
    )
    try {
      await 複製到剪貼板([表頭, ...行們].map(行 => 行.join('\t')).join('\n'))
      message.success(`已複製 ${明細行.length} 行明細`)
    } catch {
      message.error('複製失敗，請手動選中表格複製')
    }
  }

  if (!碼表) {
    return (
      <Empty
        description="尚未載入碼表，請先在首頁解析或選擇方案"
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      >
        <Button type="primary" href="/">
          前往碼表解析
        </Button>
      </Empty>
    )
  }

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card size="small">
        <Space direction="vertical" size="small" style={{ width: '100%' }}>
          <Space wrap>
            <Typography.Text strong>分層指標總覽</Typography.Text>
            <Select
              value={口徑}
              onChange={設置口徑}
              options={[
                { label: 'chai 词频库（对齐 chaifen.app）', value: 'chai' },
                { label: '本站内置字频/当量', value: 'builtin' },
              ]}
              style={{ width: 260 }}
            />
            {口徑 === 'builtin' && (
              <Select
                value={當前字頻類型}
                onChange={設置當前字頻類型}
                options={字頻類型列表.map(值 => ({ label: 值, value: 值 }))}
                style={{ width: 180 }}
              />
            )}
            <Select
              mode="multiple"
              value={顯示類型}
              onChange={設置顯示類型}
              options={表類型列表.map(值 => ({ label: 值, value: 值 }))}
              style={{ minWidth: 280 }}
              placeholder="選擇指標表"
            />
            <Button icon={<ReloadOutlined />} onClick={() => 設置重試序(序 => 序 + 1)}>
              重新載入數據
            </Button>
          </Space>
          <Typography.Text type="secondary">
            前 N /
            全部行顯示字詞數、選重數與相鄰鍵對命中次數；加權行顯示字頻加權佔比。效率「合計」即離散總選重；當量按字頻加權的每鍵對平均當量（未命中記
            0）。
          </Typography.Text>
          <Alert
            type="info"
            showIcon
            icon={<InfoCircleOutlined />}
            title={
              (口徑 === 'chai'
                ? '當前使用 chai 0.4.0 詞頻庫（76,914 條字/詞）與鍵對當量表，與 chaifen.app 截圖同口徑；點擊數值格可查看字詞明細。'
                : '當前使用本站内置字頻、詞頻與當量表；點擊數值格查看字詞明細。') +
              (碼表.詞語全碼加選重鍵表?.size
                ? ''
                : ' 當前方案無詞碼，多字全碼按字源 2.0 構詞規則由單字全碼推導（非方案原詞碼）。')
            }
          />
        </Space>
      </Card>

      {錯誤 && <Alert type="error" showIcon title={錯誤} />}
      {加載中 ? (
        <div style={{ textAlign: 'center', padding: 48 }}>
          <Spin size="large" />
        </div>
      ) : 表們.length === 0 ? (
        <Empty
          description="没有可顯示的指標表；當前方案可能没有多字詞碼表，或字頻數據爲空"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        表們.map((表, 索引) => (
          <MetricTableCard
            key={表.類型}
            表={表}
            索引={索引}
            總數={表們.length}
            onDetail={打開明細}
            onMove={方向 => 移動表(表.類型, 方向)}
          />
        ))
      )}

      <Modal
        open={明細 !== null}
        title={明細 ? 明細標題(明細) : ''}
        width={980}
        footer={[
          <Button key="copy" icon={<CopyOutlined />} onClick={複製明細}>
            複製 TSV
          </Button>,
          <Button key="close" type="primary" onClick={() => 設置明細(null)}>
            關閉
          </Button>,
        ]}
        onCancel={() => 設置明細(null)}
      >
        <Table<明細行>
          size="small"
          pagination={{ pageSize: 20, showSizeChanger: true }}
          scroll={{ x: 1000 }}
          columns={明細列}
          dataSource={明細行}
          rowKey={(行, 序) => `${行.文本}-${行.編碼}-${行.鍵對 ?? ''}-${序 ?? 0}`}
        />
      </Modal>
    </Space>
  )
}
