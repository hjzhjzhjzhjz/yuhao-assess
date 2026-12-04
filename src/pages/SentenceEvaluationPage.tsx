import { ReloadOutlined, UploadOutlined } from '@ant-design/icons'
import {
  Alert,
  Button,
  Card,
  Col,
  message,
  Progress,
  Row,
  Select,
  Space,
  Statistic,
  Table,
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
import { 當量表服務實例 } from '@/services/equivTableService'
import type { 句準結果, 整句引擎 } from '@/services/sentenceEngine'
import { 加載内置整句模型, 建立整句引擎, 評估句準率 } from '@/services/sentenceEngine'
import type {
  句子明細介面,
  整句指標介面,
  整句測評結果介面,
} from '@/services/sentenceEvaluationService'
import { 解析句子文本, 計算整句測評 } from '@/services/sentenceEvaluationService'
import type { 處理後的碼表結果介面 } from '@/types'
import { 默認選重鍵表 } from '@/types/scheme'
import { dataLoaders } from '@/utils/data-loader'
import { 公開路徑 } from '@/utils/publicPath'

const { Title, Paragraph, Text } = Typography

const 頁面容器 = styled.div`
  padding: 24px;
  max-width: 1400px;
  margin: 0 auto;
`

const 句數選項 = [
  { value: 500, label: '500 句' },
  { value: 1000, label: '1000 句' },
  { value: 2000, label: '2000 句' },
  { value: 5000, label: '5000 句' },
  { value: 10000, label: '10000 句' },
  { value: 20000, label: '20000 句' },
  { value: 50000, label: '全部 5 萬句' },
]

/** 指標卡配置：標題、取值、説明、精度；取值返回 null 時該卡不顯示 */
interface 指標卡配置 {
  名稱: string
  取值: (指標: 整句指標介面, 句準: 句準結果 | null) => number | null
  説明: string
  後綴?: string
  精度?: number
}

const 指標卡配置表: 指標卡配置[] = [
  {
    名稱: '句準率',
    取值: (_, 句準) => 句準?.首準率 ?? null,
    説明: '整句解碼排第一的比例',
    後綴: '%',
    精度: 1,
  },
  {
    名稱: '前五句準',
    取值: (_, 句準) => 句準?.前五率 ?? null,
    説明: '整句解碼進前五的比例',
    後綴: '%',
    精度: 1,
  },
  { 名稱: '每字按鍵', 取值: 指標 => 指標.每字按鍵, 説明: '含上屏與選重鍵', 精度: 3 },
  { 名稱: '每字碼長', 取值: 指標 => 指標.每字碼長, 説明: '只算編碼鍵', 精度: 2 },
  {
    名稱: '選重率',
    取值: 指標 => 指標.選重率,
    説明: '需按選重鍵的單元佔比',
    後綴: '%',
    精度: 2,
  },
  {
    名稱: '零選重句',
    取值: 指標 => 指標.零選重句佔比,
    説明: '整句一次選重都不用',
    後綴: '%',
    精度: 1,
  },
  { 名稱: '鍵均當量', 取值: 指標 => 指標.鍵均當量, 説明: '每個相鄰鍵對的平均當量', 精度: 3 },
  {
    名稱: '同指連擊',
    取值: 指標 => 指標.同指率,
    説明: '同指不同鍵 ÷ 可判定鍵對',
    後綴: '%',
    精度: 2,
  },
]

interface 對比行 {
  類型: string
  指標: 整句指標介面
  句準: 句準結果 | null
}

const 對比列: ColumnsType<對比行> = [
  {
    title: '碼表',
    dataIndex: '類型',
    width: 90,
    render: (值: string) => <Tag color={值 === '簡碼' ? 'cyan' : 'default'}>{值}</Tag>,
  },
  {
    title: '句準率',
    align: 'right',
    width: 100,
    render: (_, 行) => (行.句準 ? `${行.句準.首準率.toFixed(1)}%` : '-'),
  },
  {
    title: '前五句準',
    align: 'right',
    width: 100,
    render: (_, 行) => (行.句準 ? `${行.句準.前五率.toFixed(1)}%` : '-'),
  },
  {
    title: '平均名次',
    align: 'right',
    width: 100,
    render: (_, 行) => (行.句準 ? 行.句準.平均名次.toFixed(2) : '-'),
  },
  {
    title: '每字按鍵',
    align: 'right',
    width: 100,
    render: (_, 行) => 行.指標.每字按鍵.toFixed(3),
  },
  {
    title: '每字碼長',
    align: 'right',
    width: 100,
    render: (_, 行) => 行.指標.每字碼長.toFixed(2),
  },
  {
    title: '選重率',
    align: 'right',
    width: 100,
    render: (_, 行) => `${行.指標.選重率.toFixed(2)}%`,
  },
  {
    title: '零選重句',
    align: 'right',
    width: 100,
    render: (_, 行) => `${行.指標.零選重句佔比.toFixed(1)}%`,
  },
  {
    title: '鍵均當量',
    align: 'right',
    width: 100,
    render: (_, 行) => 行.指標.鍵均當量.toFixed(3),
  },
  {
    title: '同指連擊',
    align: 'right',
    width: 100,
    render: (_, 行) => `${行.指標.同指率.toFixed(2)}%`,
  },
  {
    title: '每句按鍵',
    align: 'right',
    width: 100,
    render: (_, 行) => 行.指標.每句按鍵.toFixed(1),
  },
]

// 明細列：碼表没有詞語數據時不顯示「詞數」，免得一列全是 0 讓人誤會
const 建明細列 = (使用詞表: boolean, 名次表: Map<string, number>): ColumnsType<句子明細介面> => {
  const 取排名 = (句子: string) => 名次表.get(句子) ?? 0
  const 列: ColumnsType<句子明細介面> = [
    {
      title: '句子',
      dataIndex: '句子',
      ellipsis: true,
    },
    { title: '字數', dataIndex: '字數', width: 70, align: 'right' },
  ]
  if (使用詞表) 列.push({ title: '詞數', dataIndex: '詞數', width: 70, align: 'right' })
  列.push(
    {
      title: '簡碼按鍵',
      dataIndex: '簡碼按鍵',
      width: 100,
      align: 'right',
    },
    {
      title: '每字按鍵',
      dataIndex: '簡碼每字按鍵',
      width: 110,
      align: 'right',
      defaultSortOrder: 'descend',
      sorter: (甲, 乙) => 甲.簡碼每字按鍵 - 乙.簡碼每字按鍵,
      render: (值: number) => 值.toFixed(3),
    },
    {
      title: '簡碼選重',
      dataIndex: '簡碼選重',
      width: 100,
      align: 'right',
      sorter: (甲, 乙) => 甲.簡碼選重 - 乙.簡碼選重,
    },
    {
      title: '全碼按鍵',
      dataIndex: '全碼按鍵',
      width: 100,
      align: 'right',
    },
    {
      title: '全碼名次',
      key: '全碼名次',
      width: 100,
      align: 'right',
      // 0 = 没進前五或未計算，排在最後
      sorter: (甲, 乙) => (取排名(甲.句子) || 99) - (取排名(乙.句子) || 99),
      render: (_, 行) => {
        const 名次 = 取排名(行.句子)
        return 名次 > 0 && 名次 <= 5 ? 名次 : '-'
      },
    }
  )
  return 列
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
  const [句數, 設置句數] = useState(1000)
  const [結果, 設置結果] = useState<整句測評結果介面 | null>(null)
  const [句準, 設置句準] = useState<句準結果 | null>(null)
  const [句準進度, 設置句準進度] = useState(0)
  const [計算中, 設置計算中] = useState(false)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [句準錯誤, 設置句準錯誤] = useState<string | null>(null)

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

  // 當量表用於鍵均當量，缺了就不算（不阻塞測評）
  useEffect(() => {
    if (Object.keys(當量表).length > 0) return
    當量表服務實例.加載當量表().catch((e: unknown) => {
      console.warn('當量表加載失敗，鍵均當量將留空', e)
    })
  }, [當量表])

  const 當前語料 = 上傳句庫 ?? 内置句庫
  const 語料來源名 = 上傳句庫 ? `上傳：${上傳檔名 || '句子文件'}` : '内置 Hime 五萬句'

  const 待測句子 = useMemo(() => {
    if (!當前語料) return []
    return 當前語料.slice(0, 句數)
  }, [當前語料, 句數])

  const 選重鍵表 = 當前方案?.方案參數?.選重鍵表 ?? 默認選重鍵表

  const 執行測評 = useCallback(async () => {
    if (!處理後碼表) {
      設置錯誤信息('請先上傳碼表（「碼表處理」頁），整句測評要靠它計算每字按鍵')
      return
    }
    if (待測句子.length === 0) {
      設置錯誤信息('語料尚未就緒')
      return
    }

    設置計算中(true)
    設置錯誤信息(null)
    設置句準錯誤(null)
    設置句準(null)
    設置句準進度(0)

    try {
      // 一、按鍵／選重／當量（純統計，同步）
      const 測評結果 = 計算整句測評(處理後碼表, 待測句子, {
        當量表: Object.keys(當量表).length > 0 ? 當量表 : undefined,
        選重鍵表,
        明細上限: 200,
      })
      設置結果(測評結果)

      // 二、句準率：内置 HFNGMF 模型 + 詞圖 + beam 解碼，逐字全碼連打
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
      const 引擎: 整句引擎 = 建立整句引擎(模型, 處理後碼表, 字頻, 詞頻)
      const 句準結果 = await 評估句準率(引擎.解碼器, 處理後碼表, 待測句子, {
        上限: 句數,
        回調: (完成, 總) => 設置句準進度(Math.round((完成 / Math.max(總, 1)) * 100)),
      })
      設置句準(句準結果)
    } catch (e) {
      設置句準錯誤(e instanceof Error ? e.message : '句準率計算失敗')
    } finally {
      設置計算中(false)
      設置句準進度(0)
    }
  }, [處理後碼表, 待測句子, 當量表, 選重鍵表, 句數])

  // 碼表就緒（或換了新碼表、句數變了）時自動測評一次
  const 上次碼表 = useRef<unknown>(null)
  const 上次句數 = useRef<number>(0)
  useEffect(() => {
    if (!處理後碼表 || 待測句子.length === 0) return
    if (上次碼表.current === 處理後碼表 && 上次句數.current === 句數) return
    上次碼表.current = 處理後碼表
    上次句數.current = 句數
    void 執行測評()
  }, [處理後碼表, 待測句子.length, 句數, 執行測評])

  const 簡碼指標 = 結果?.簡碼
  const 對比數據: 對比行[] = 結果
    ? [
        { 類型: '全碼', 指標: 結果.全碼, 句準 },
        { 類型: '簡碼', 指標: 結果.簡碼, 句準: null },
      ]
    : []
  const 名次表 = 句準?.名次表 ?? new Map<string, number>()
  const 明細列 = useMemo(() => 建明細列(結果?.使用詞表 ?? false, 名次表), [結果?.使用詞表, 名次表])

  return (
    <頁面容器>
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        <div>
          <Title level={3} style={{ marginBottom: 4 }}>
            整句測評
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            拿真實句子編碼，模擬一次連續打完：句準率走<b>整句逐字全碼連打</b>——把每字最長全碼拼成
            一條鍵流（不含上屏與選重鍵），交給内置形碼整句引擎（HFNGMF v1 三元模型 + 詞圖 + beam
            解碼）解回候選句子，看原句排第幾，排第一即「句準率」，進前五即「前五句準」。
            按鍵與當量另算：分詞用正向最大匹配（最長 8 字），每字按鍵含上屏鍵與選重鍵，鍵均當量
            按真實鍵串的相鄰鍵對統計（口徑對齊 Hime 的 equiv/key）。簡碼靠選重定位，不做整句句準。
            内置語料取自 Hime 的 test_sentences_50k（MIT 授權）。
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

        <Card size="small">
          <Space wrap size={12}>
            <span>語料</span>
            <Text strong>{語料來源名}</Text>
            {當前語料 && <Text type="secondary">共 {當前語料.length.toLocaleString()} 句</Text>}
            <span>測評句數</span>
            <Select
              value={句數}
              onChange={設置句數}
              options={句數選項}
              style={{ width: 140 }}
              disabled={!當前語料}
            />
            <Upload
              accept=".txt,text/plain"
              showUploadList={false}
              beforeUpload={file => {
                const 讀取 = new FileReader()
                讀取.onload = () => {
                  const 文本 = String(讀取.result ?? '')
                  const 句子 = 解析句子文本(文本)
                  if (句子.length === 0) {
                    message.error('文件裏没有可用的中文句子（一行一句）')
                    return
                  }
                  設置上傳句庫(句子)
                  設置上傳檔名(file.name)
                  設置結果(null)
                  設置句準(null)
                  message.success(`已載入 ${句子.length.toLocaleString()} 句`)
                }
                讀取.readAsText(file, 'utf-8')
                return false
              }}
            >
              <Button icon={<UploadOutlined />}>上傳句子 txt</Button>
            </Upload>
            {上傳句庫 && (
              <Button
                onClick={() => {
                  設置上傳句庫(null)
                  設置上傳檔名('')
                  設置結果(null)
                  設置句準(null)
                }}
              >
                恢復内置語料
              </Button>
            )}
            <Button
              type="primary"
              icon={<ReloadOutlined />}
              onClick={() => void 執行測評()}
              loading={計算中}
              disabled={!處理後碼表 || 待測句子.length === 0}
            >
              開始測評
            </Button>
            {語料載入中 && <Text type="secondary">語料加載中…</Text>}
            {當前方案?.元數據?.方案名 && (
              <Text type="secondary">方案：{當前方案.元數據.方案名}</Text>
            )}
          </Space>
        </Card>

        {錯誤信息 && (
          <Alert
            type="error"
            showIcon
            closable
            title={錯誤信息}
            onClose={() => 設置錯誤信息(null)}
          />
        )}

        {簡碼指標 && 結果 && (
          <>
            <Row gutter={[12, 12]}>
              {指標卡配置表.map(配置 => {
                const 值 = 配置.取值(簡碼指標, 句準)
                if (值 === null) return null
                return (
                  <Col key={配置.名稱} xs={12} sm={8} lg={3}>
                    <Card size="small">
                      <Statistic
                        title={配置.名稱}
                        value={值}
                        precision={配置.精度}
                        suffix={配置.後綴}
                      />
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {配置.説明}
                      </Text>
                    </Card>
                  </Col>
                )
              })}
            </Row>

            <Card size="small" title="全碼 / 簡碼 對比">
              <Table
                rowKey="類型"
                size="small"
                pagination={false}
                columns={對比列}
                dataSource={對比數據}
                scroll={{ x: 'max-content' }}
              />
              <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: 12 }}>
                有效句 {簡碼指標.句數.toLocaleString()} 句 · 共 {簡碼指標.總字數.toLocaleString()}{' '}
                字 · 缺字句 {結果.缺字句數.toLocaleString()} 句
                {結果.缺字例.length > 0 && `（例：${結果.缺字例[0]}）`}
              </Paragraph>
            </Card>

            <Card
              size="small"
              title="句準率（整句逐字全碼連打）"
              extra={
                計算中 && 句準進度 > 0 ? (
                  <Progress percent={句準進度} size="small" style={{ width: 180, margin: 0 }} />
                ) : null
              }
            >
              {句準錯誤 && (
                <Alert type="error" showIcon style={{ marginBottom: 12 }} title={句準錯誤} />
              )}
              {!句準 && !句準錯誤 && (
                <Text type="secondary">
                  {計算中 ? '整句解碼中…（句數越多越慢）' : '測評後在此顯示句準率與錯例'}
                </Text>
              )}
              {句準 && (
                <>
                  <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
                    句準率 {句準.首準率.toFixed(1)}% · 前五率 {句準.前五率.toFixed(1)}% · 平均名次{' '}
                    {句準.平均名次.toFixed(2)} · 有效句 {句準.句數.toLocaleString()} 句 · 缺字句{' '}
                    {句準.缺字句.toLocaleString()} 句。模型只用語料後 45,000 句訓練，測評取前{' '}
                    {句準.句數.toLocaleString()} 句，兩者不重疊。
                  </Paragraph>
                  {句準.錯例.length > 0 ? (
                    <Table
                      size="small"
                      rowKey={(行, 序) => `${序}-${行.碼.slice(0, 12)}`}
                      dataSource={句準.錯例}
                      pagination={{ pageSize: 10, showSizeChanger: false }}
                      columns={[
                        { title: '原句', dataIndex: '句子', ellipsis: true },
                        { title: '解碼首選', dataIndex: '首選', ellipsis: true, width: 320 },
                        {
                          title: '名次',
                          dataIndex: '名次',
                          width: 80,
                          align: 'right',
                          render: (值: number) => (值 > 5 ? '未進前五' : 值),
                        },
                      ]}
                    />
                  ) : (
                    <Text type="secondary">
                      没有錯例——原句全部排在第一位。方案的全碼本身足够唯一時就是這個結果，屬正常。
                    </Text>
                  )}
                </>
              )}
            </Card>

            <Card size="small" title="最費勁的句子（按簡碼每字按鍵降序）">
              <Table
                rowKey={(行, 索引) => `${行.句子}-${索引}`}
                size="small"
                columns={明細列}
                dataSource={結果.明細}
                pagination={{ pageSize: 20, showSizeChanger: false }}
                scroll={{ x: 'max-content' }}
                locale={{ emptyText: '没有可展示的句子' }}
              />
            </Card>
          </>
        )}
      </Space>
    </頁面容器>
  )
}

export default 整句測評頁
