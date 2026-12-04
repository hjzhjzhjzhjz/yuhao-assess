import {
  DeleteOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  ReloadOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Empty,
  Input,
  InputNumber,
  Modal,
  message,
  Popconfirm,
  Progress,
  Row,
  Segmented,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useAtom } from 'jotai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import styled from 'styled-components'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import type {
  句準結果,
  整句引擎,
  模型信息介面,
  用户條目,
  用户統計,
  用户表類别,
} from '@/services/sentenceEngine'
import { 加載内置整句模型, 建立整句引擎, 用户語言模型, 評估句準率 } from '@/services/sentenceEngine'
import {
  保存用户模型字節,
  清除用户模型字節,
  讀取用户模型字節,
} from '@/services/sentenceEngine/store'
import type { 處理後的碼表結果介面 } from '@/types'
import { dataLoaders } from '@/utils/data-loader'
import { 公開路徑 } from '@/utils/publicPath'

const { Title, Paragraph, Text } = Typography

const 頁面容器 = styled.div`
  padding: 24px;
  max-width: 1400px;
  margin: 0 auto;
`

const 候選列表 = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 12px;
`

const 候選行 = styled.div<{ $首選?: boolean }>`
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 8px;
  background: ${p => (p.$首選 ? 'rgba(42,157,143,0.10)' : 'rgba(0,0,0,0.02)')};
  border: 1px solid ${p => (p.$首選 ? 'rgba(42,157,143,0.45)' : 'transparent')};
`

const 已上屏框 = styled.div`
  min-height: 52px;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(42, 157, 143, 0.08);
  font-size: 18px;
  line-height: 1.6;
  word-break: break-all;
`

const 句數選項 = [
  { value: 300, label: '300 句' },
  { value: 1000, label: '1000 句' },
  { value: 3000, label: '3000 句' },
  { value: 5000, label: '5000 句' },
]

function 格式化字節(字節: number): string {
  if (字節 >= 1024 * 1024) return `${(字節 / 1024 / 1024).toFixed(2)} MB`
  if (字節 >= 1024) return `${(字節 / 1024).toFixed(1)} KB`
  return `${字節} B`
}

export default function SentenceEnginePage() {
  const [碼表數據] = useAtom(碼表原子狀態)
  const 碼表 = 碼表數據 as 處理後的碼表結果介面 | null

  const [模型, 設置模型] = useState<整句引擎['模型'] | null>(null)
  const [模型錯誤, 設置模型錯誤] = useState<string | null>(null)
  const [字頻, 設置字頻] = useState<Record<string, number> | null>(null)
  const [詞頻, 設置詞頻] = useState<Record<string, number> | null>(null)

  const [用户, 設置用户] = useState<用户語言模型 | null>(null)
  const [用户版本, 設置用户版本] = useState(0)

  const [輸入碼, 設置輸入碼] = useState('')
  const [已上屏, 設置已上屏] = useState('')
  const [自動上屏開, 設置自動上屏開] = useState(true)
  const [學習開, 設置學習開] = useState(true)

  const [表類别, 設置表類别] = useState<用户表類别>('bigram')
  const [搜尋, 設置搜尋] = useState('')
  const [編緝項, 設置編緝項] = useState<用户條目 | null>(null)
  const [編緝值, 設置編緝值] = useState<number>(1)

  const [句數, 設置句數] = useState(1000)
  const [評估中, 設置評估中] = useState(false)
  const [進度, 設置進度] = useState(0)
  const [句準, 設置句準] = useState<句準結果 | null>(null)

  const 上次碼 = useRef('')
  const 上下文 = useRef('')

  // 模型 + 頻數：模型只下一次，頻數用於詞圖排序
  useEffect(() => {
    let 取消 = false
    加載内置整句模型()
      .then(值 => {
        if (!取消) 設置模型(值)
      })
      .catch((e: unknown) => {
        if (!取消) 設置模型錯誤(e instanceof Error ? e.message : '加載失敗')
      })
    dataLoaders
      .charAbsoluteFrequencyZhihu()
      .then(數據 => {
        if (!取消) 設置字頻(數據 as Record<string, number>)
      })
      .catch(() => undefined)
    dataLoaders
      .wordAbsoluteFrequencySC()
      .then(數據 => {
        if (!取消) 設置詞頻(數據 as Record<string, number>)
      })
      .catch(() => undefined)
    return () => {
      取消 = true
    }
  }, [])

  // 用户模型：從 IndexedDB 讀回
  useEffect(() => {
    let 取消 = false
    讀取用户模型字節()
      .then(字節 => {
        if (取消) return
        if (!字節) {
          設置用户(new 用户語言模型())
          return
        }
        try {
          設置用户(用户語言模型.讀取(字節))
        } catch {
          設置用户(new 用户語言模型())
        }
      })
      .catch(() => {
        if (!取消) 設置用户(new 用户語言模型())
      })
    return () => {
      取消 = true
    }
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: 用户版本用來重建解碼器，讓新學的詞立刻參與重排
  const 引擎 = useMemo<整句引擎 | null>(() => {
    if (!模型 || !碼表) return null
    return 建立整句引擎(模型, 碼表, 字頻 ?? undefined, 詞頻 ?? undefined, 用户)
    // 用户版本變化時重建解碼器，讓新學的詞參與重排
  }, [模型, 碼表, 字頻, 詞頻, 用户, 用户版本])

  const 候選 = useMemo(() => {
    if (!引擎 || !輸入碼) return []
    return 引擎.解碼器.解碼(輸入碼, 上下文.current, true)
  }, [引擎, 輸入碼])

  const 保存用户 = useCallback((目標: 用户語言模型) => {
    保存用户模型字節(目標.匯出()).catch(() => {
      message.warning('用户模型保存失敗，本次會話内仍然有效')
    })
  }, [])

  const 學習 = useCallback(
    (文本: string) => {
      if (!學習開 || !用户 || !文本) return
      if (用户.記録(文本, 上下文.current)) {
        上下文.current = `${上下文.current}${文本}`.slice(-8)
        設置用户版本(v => v + 1)
        保存用户(用户)
      }
    },
    [學習開, 用户, 保存用户]
  )

  // 輸入即解碼；開啓自動上屏時按 Hime 的會話規則逐鍵判定
  const 處理輸入 = (新碼: string) => {
    const 舊碼 = 上次碼.current
    const 追加 = 新碼.length === 舊碼.length + 1 && 新碼.startsWith(舊碼)
    上次碼.current = 新碼

    if (!引擎) {
      設置輸入碼(新碼)
      return
    }
    const 結果 = 引擎.自動上屏.按鍵(新碼, 追加, 自動上屏開, 上下文.current)
    if (結果) {
      設置已上屏(前 => 前 + 結果.文本)
      學習(結果.文本)
      上次碼.current = 結果.保留碼
      設置輸入碼(結果.保留碼)
      return
    }
    設置輸入碼(新碼)
  }

  const 上屏首選 = () => {
    const 首 = 候選[0]
    if (!首) return
    設置已上屏(前 => 前 + 首.文本)
    學習(首.文本)
    引擎?.自動上屏.重置()
    上次碼.current = ''
    設置輸入碼('')
  }

  const 重設 = () => {
    引擎?.自動上屏.重置()
    上次碼.current = ''
    上下文.current = ''
    設置輸入碼('')
    設置已上屏('')
  }

  // ---- 用户模型 ----
  const 用户統計: 用户統計 | null = 用户?.統計 ?? null
  // biome-ignore lint/correctness/useExhaustiveDependencies: 用户版本用來刷新查詢結果
  const 查詢結果 = useMemo(() => {
    if (!用户) return { 總數: 0, 條目: [] as 用户條目[] }
    return 用户.查詢(表類别, 搜尋, 200, 0)
    // 用户版本變化要重新查
  }, [用户, 表類别, 搜尋, 用户版本])

  const 用户列: ColumnsType<用户條目> = [
    {
      title: '上下文',
      width: 160,
      render: (_, 行) =>
        行.類别 === 'trigram'
          ? `${行.前二 || '（句首）'} ${行.前一 || '（句首）'}`
          : 行.前一 || '（句首）',
    },
    { title: '字', dataIndex: '字', width: 90 },
    {
      title: '次數',
      dataIndex: '次數',
      width: 100,
      align: 'right',
      sorter: (a, b) => a.次數 - b.次數,
    },
    {
      title: '語境總量',
      dataIndex: '總量',
      width: 110,
      align: 'right',
    },
    {
      title: '佔比',
      width: 100,
      align: 'right',
      render: (_, 行) => (行.總量 > 0 ? `${((行.次數 / 行.總量) * 100).toFixed(1)}%` : '-'),
    },
    {
      title: '操作',
      width: 150,
      render: (_, 行) => (
        <Space size={4}>
          <Button
            size="small"
            onClick={() => {
              設置編緝項(行)
              設置編緝值(行.次數)
            }}
          >
            改
          </Button>
          <Popconfirm
            title="删除這條記録？"
            onConfirm={() => {
              if (!用户) return
              用户.編緝({ 動作: 'delete', 類别: 行.類别, 前二: 行.前二, 前一: 行.前一, 字: 行.字 })
              設置用户版本(v => v + 1)
              保存用户(用户)
            }}
          >
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const 匯出用户模型 = () => {
    if (!用户) return
    const 字節 = 用户.匯出()
    const 連結 = document.createElement('a')
    連結.href = URL.createObjectURL(
      new Blob([字節 as BlobPart], { type: 'application/octet-stream' })
    )
    連結.download = 'user.hng'
    連結.click()
    URL.revokeObjectURL(連結.href)
  }

  const 匯入用户模型 = async (文件: File) => {
    try {
      const 字節 = new Uint8Array(await 文件.arrayBuffer())
      const 載入 = 用户語言模型.讀取(字節)
      設置用户(載入)
      設置用户版本(v => v + 1)
      保存用户(載入)
      message.success(
        `已載入用户模型：${載入.統計.一元} 字 / ${載入.統計.二元} 二元 / ${載入.統計.三元} 三元`
      )
    } catch (e) {
      message.error(e instanceof Error ? e.message : '不是合法的 user.hng')
    }
  }

  // ---- 句準率 ----
  const 跑句準 = async () => {
    if (!引擎 || !碼表) return
    設置評估中(true)
    設置進度(0)
    設置句準(null)
    try {
      const 響應 = await fetch(公開路徑('/data/sentences-zh-50k.txt'))
      const 文本 = await 響應.text()
      const 句子列 = 文本.split(/\r?\n/).filter(Boolean)
      const 結果 = await 評估句準率(引擎.解碼器, 碼表, 句子列, {
        上限: 句數,
        回調: (完成, 總) => 設置進度(Math.round((完成 / Math.max(總, 1)) * 100)),
      })
      設置句準(結果)
    } catch (e) {
      message.error(e instanceof Error ? e.message : '測評失敗')
    } finally {
      設置評估中(false)
    }
  }

  const 模型信息: 模型信息介面 | null = 模型?.信息 ?? null

  return (
    <頁面容器>
      <Title level={2} style={{ marginBottom: 4 }}>
        形碼整句
      </Title>
      <Paragraph type="secondary">
        把整段鍵流解碼成<b>整句</b>：詞圖給出每個位置能切出的詞，字級三 gram 模型（HFNGMF v1 /{' '}
        <Text code>.hng</Text>）給候選鏈打分，beam search 取最優路徑。整段恰好命中一條詞圖邊時
        保持詞庫序、兩個模型都不重排；多條表内條目拼出的句子才按分數競爭。
      </Paragraph>

      {!碼表 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="尚未載入碼表"
          description="請先在首頁載入方案碼表（方案卡片上的上傳圖標），詞圖與句準率都需要它。"
        />
      )}
      {模型錯誤 && <Alert type="error" showIcon style={{ marginBottom: 16 }} message={模型錯誤} />}

      <Row gutter={[12, 12]}>
        <Col xs={24} md={8}>
          <Card size="small" title="整句模型">
            {模型信息 ? (
              <Space direction="vertical" size={2} style={{ fontSize: 12 }}>
                <Text>
                  {模型信息.格式} · {模型信息.詞表大小.toLocaleString()} 詞表
                </Text>
                <Text type="secondary">
                  二元行 {模型信息.二元行數.toLocaleString()} / 三元行{' '}
                  {模型信息.三元行數.toLocaleString()}
                </Text>
                <Text type="secondary">
                  碼位 {模型信息.碼位寬度} 位 · 量化 {模型信息.量化倍頻程} 倍頻程
                </Text>
                <Text type="secondary">
                  {格式化字節(模型信息.文件字節)} · {模型信息.構建標識}
                </Text>
              </Space>
            ) : (
              <Text type="secondary">加載中…</Text>
            )}
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card size="small" title="詞圖">
            {引擎 ? (
              <Space direction="vertical" size={2} style={{ fontSize: 12 }}>
                <Text>{引擎.詞圖.邊數.toLocaleString()} 條邊</Text>
                <Text type="secondary">
                  碼長 {引擎.詞圖.碼長集合().join(' / ')} · 最長 {引擎.詞圖.最大碼長}
                </Text>
                <Text type="secondary">
                  {碼表?.詞語全碼加選重鍵表
                    ? '含詞語邊（按詞頻排序）'
                    : '僅單字邊（碼表無詞語數據）'}
                </Text>
              </Space>
            ) : (
              <Text type="secondary">等碼表</Text>
            )}
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card size="small" title="用户模型 user.hng">
            {用户統計 ? (
              <Space direction="vertical" size={2} style={{ fontSize: 12 }}>
                <Text>
                  {用户統計.總字數.toLocaleString()} 字 · {用户統計.一元.toLocaleString()} 一元
                </Text>
                <Text type="secondary">
                  {用户統計.二元.toLocaleString()} 二元 / {用户統計.三元.toLocaleString()} 三元
                </Text>
                <Text type="secondary">
                  {用户統計.總字數 > 0 ? '已在參與重排' : '還没學到東西'}
                </Text>
              </Space>
            ) : (
              <Text type="secondary">讀取中…</Text>
            )}
          </Card>
        </Col>
      </Row>

      <Card
        size="small"
        title="解碼組字"
        style={{ marginTop: 16 }}
        extra={
          <Space>
            <Text type="secondary" style={{ fontSize: 12 }}>
              自動上屏
            </Text>
            <Segmented
              size="small"
              value={自動上屏開 ? '開' : '關'}
              options={['開', '關']}
              onChange={值 => {
                設置自動上屏開(值 === '開')
                引擎?.自動上屏.重置()
                上次碼.current = 輸入碼
              }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              學習
            </Text>
            <Segmented
              size="small"
              value={學習開 ? '開' : '關'}
              options={['開', '關']}
              onChange={值 => 設置學習開(值 === '開')}
            />
          </Space>
        }
      >
        <Input
          size="large"
          placeholder="輸入編碼（a–z，可帶 ; ' 數字選重），邊打邊解"
          value={輸入碼}
          onChange={e => 處理輸入(e.target.value.replace(/[^a-zA-Z;'0-9]/g, '').toLowerCase())}
          onPressEnter={上屏首選}
          disabled={!引擎}
          suffix={
            <Space>
              <Button size="small" type="primary" onClick={上屏首選} disabled={!候選.length}>
                上屏首選
              </Button>
              <Button size="small" icon={<ReloadOutlined />} onClick={重設}>
                重設
              </Button>
            </Space>
          }
        />

        <Divider style={{ margin: '14px 0 8px' }} titlePlacement="start">
          <Text type="secondary" style={{ fontSize: 12 }}>
            已上屏
          </Text>
        </Divider>
        <已上屏框>
          {已上屏 || (
            <Text type="secondary">（還没上屏；開啓自動上屏後，前綴份額足够高會自動吐字）</Text>
          )}
        </已上屏框>

        <Divider style={{ margin: '14px 0 8px' }} titlePlacement="start">
          <Text type="secondary" style={{ fontSize: 12 }}>
            候選（{候選.length}）
          </Text>
        </Divider>
        {候選.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有候選" />
        ) : (
          <候選列表>
            {候選.slice(0, 8).map((候, 序) => (
              <候選行 key={`${候.文本}-${序}`} $首選={序 === 0}>
                <Tag color={序 === 0 ? 'green' : 'default'}>{序 + 1}</Tag>
                <Text strong={序 === 0} style={{ fontSize: 16 }}>
                  {候.文本}
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {候.分段}
                </Text>
                <Text type="secondary" style={{ fontSize: 12, marginLeft: 'auto' }}>
                  分數 {候.分數.toFixed(2)} · 名次 {候.最大名次} · {候.邊數} 邊
                </Text>
              </候選行>
            ))}
          </候選列表>
        )}
      </Card>

      <Card
        size="small"
        title="用户模型（學習個人用詞，參與重排）"
        style={{ marginTop: 16 }}
        extra={
          <Space>
            <Select
              size="small"
              value={表類别}
              style={{ width: 110 }}
              onChange={值 => 設置表類别(值)}
              options={[
                { value: 'char', label: '單字' },
                { value: 'bigram', label: '二元' },
                { value: 'trigram', label: '三元' },
              ]}
            />
            <Input
              size="small"
              allowClear
              placeholder="搜尋上下文或字"
              style={{ width: 180 }}
              value={搜尋}
              onChange={e => 設置搜尋(e.target.value)}
            />
            <Button
              size="small"
              icon={<DownloadOutlined />}
              onClick={匯出用户模型}
              disabled={!用户}
            >
              匯出
            </Button>
            <label>
              <input
                type="file"
                accept=".hng"
                style={{ display: 'none' }}
                onChange={e => {
                  const 文件 = e.target.files?.[0]
                  if (文件) 匯入用户模型(文件)
                  e.target.value = ''
                }}
              />
              <Button size="small" icon={<UploadOutlined />}>
                匯入
              </Button>
            </label>
            <Popconfirm
              title="清空整個用户模型？"
              onConfirm={() => {
                if (!用户) return
                用户.編緝({ 動作: 'clear', 類别: 'char', 字: '一' })
                設置用户版本(v => v + 1)
                清除用户模型字節()
                message.success('已清空')
              }}
            >
              <Button size="small" danger>
                清空
              </Button>
            </Popconfirm>
          </Space>
        }
      >
        <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 8 }}>
          只學習含漢字的上屏文本，標點與英文不記；每個會話從句首起鏈，上下文只取本會話末兩字。
          打分在概率空間插值，語境没見過就保持默認模型的分數。
        </Paragraph>
        <Table
          size="small"
          rowKey="鍵"
          columns={用户列}
          dataSource={查詢結果.條目}
          pagination={{ pageSize: 8, size: 'small', showSizeChanger: false }}
          locale={{
            emptyText:
              用户統計 && 用户統計.總字數 > 0
                ? '這個類别没有條目'
                : '還没有學到數據，先在下面打幾句',
          }}
        />
        <Text type="secondary" style={{ fontSize: 12 }}>
          共 {查詢結果.總數.toLocaleString()} 條（按次數降序，只列前 200）
        </Text>
      </Card>

      <Card
        size="small"
        title="句準率（整句逐字全碼連打）"
        style={{ marginTop: 16 }}
        extra={
          <Space>
            <Select
              size="small"
              value={句數}
              style={{ width: 110 }}
              onChange={設置句數}
              options={句數選項}
            />
            <Button
              size="small"
              type="primary"
              icon={<ExperimentOutlined />}
              loading={評估中}
              onClick={跑句準}
              disabled={!引擎}
            >
              開始測評
            </Button>
          </Space>
        }
      >
        <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 8 }}>
          原句逐字取全碼拼成鍵流，交給上面的解碼器，看原句在候選裏排第幾：排第一即首準率，進前五即前五率。
          碼表缺字的句子整句跳過並單列。模型只用語料後 45000 句訓練，默認測試集是前 1000
          句，兩者不重疊。
        </Paragraph>
        {評估中 && <Progress percent={進度} size="small" />}
        {句準 && (
          <>
            <Row gutter={[12, 12]}>
              <Col xs={12} md={6}>
                <Statistic title="首準率" value={句準.首準率} precision={2} suffix="%" />
              </Col>
              <Col xs={12} md={6}>
                <Statistic title="前五率" value={句準.前五率} precision={2} suffix="%" />
              </Col>
              <Col xs={12} md={6}>
                <Statistic title="平均名次" value={句準.平均名次} precision={2} />
              </Col>
              <Col xs={12} md={6}>
                <Statistic title="有效句 / 缺字句" value={`${句準.句數} / ${句準.缺字句}`} />
              </Col>
            </Row>
            {句準.樣例.length > 0 && (
              <Table
                size="small"
                style={{ marginTop: 12 }}
                rowKey={(行, 序) => `${序}-${行.碼.slice(0, 12)}`}
                dataSource={句準.樣例}
                pagination={{ pageSize: 5, size: 'small', showSizeChanger: false }}
                columns={[
                  { title: '原句', dataIndex: '句子', ellipsis: true },
                  { title: '解碼首選', dataIndex: '首選', ellipsis: true, width: 260 },
                  { title: '名次', dataIndex: '名次', width: 80, align: 'right' },
                ]}
              />
            )}
          </>
        )}
      </Card>

      <Modal
        open={編緝項 !== null}
        title="修改這條學習記録"
        okText="保存"
        cancelText="取消"
        onCancel={() => 設置編緝項(null)}
        onOk={() => {
          if (!用户 || !編緝項) return
          用户.編緝({
            動作: 'set',
            類别: 編緝項.類别,
            前二: 編緝項.前二,
            前一: 編緝項.前一,
            字: 編緝項.字,
            次數: 編緝值,
          })
          設置用户版本(v => v + 1)
          保存用户(用户)
          設置編緝項(null)
        }}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Text>
            上下文{' '}
            <Text code>{`${編緝項?.前二 ?? ''} ${編緝項?.前一 ?? ''}`.trim() || '（句首）'}</Text> →
            字 <Text code>{編緝項?.字}</Text>
          </Text>
          <InputNumber
            min={0}
            value={編緝值}
            onChange={值 => 設置編緝值(typeof 值 === 'number' ? 值 : 0)}
            addonAfter="次（0 = 删除）"
          />
        </Space>
      </Modal>
    </頁面容器>
  )
}
