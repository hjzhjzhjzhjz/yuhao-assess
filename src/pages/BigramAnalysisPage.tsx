import { ReloadOutlined } from '@ant-design/icons'
import {
  Alert,
  Button,
  Card,
  Input,
  message,
  Progress,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useAtom } from 'jotai'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import styled from 'styled-components'
import { 連擊分析原子狀態 } from '@/atoms/bigramAnalysis'
import type { 字頻表類型 } from '@/atoms/charFrequency'
import { 字頻表緩存原子狀態, 當前字頻表類型原子狀態 } from '@/atoms/charFrequency'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import type { 連擊字例介面, 連擊指標介面, 鍵對統計介面 } from '@/services/bigramAnalysisService'
import { 計算連擊分析 } from '@/services/bigramAnalysisService'
import type { 處理後的碼表結果介面 } from '@/types'
import { 手指顯示順序 } from '@/utils/keyboardLayout'

const { Title, Paragraph, Text } = Typography

const PageContainer = styled.div`
  padding: 24px;
  max-width: 1400px;
  margin: 0 auto;
`

const 指標格 = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
  margin-bottom: 20px;
`

const 指標卡 = styled.div`
  border: 1px solid #303030;
  border-radius: 8px;
  padding: 14px 16px;
  background: rgba(255, 255, 255, 0.02);
`

const 指標名 = styled.div`
  font-size: 13px;
  color: #8c8c8c;
  margin-bottom: 6px;
`

const 指標值 = styled.div`
  font-size: 26px;
  font-weight: 600;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
`

const 指標注 = styled.div`
  font-size: 12px;
  color: #8c8c8c;
  margin-top: 4px;
`

const 區塊 = styled.div`
  margin-bottom: 20px;
`

const 區塊題 = styled.div`
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 10px;
`

const 條目 = styled.div`
  display: grid;
  grid-template-columns: 90px 1fr 90px;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
  font-size: 13px;
`

const 排版行 = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`

const 數字 = styled.span`
  font-variant-numeric: tabular-nums;
  text-align: right;
  color: #8c8c8c;
`

const 分類色: Record<鍵對統計介面['類别'], string> = {
  同指跨排: 'red',
  同指同排: 'orange',
  同手異指: 'gold',
  同鍵重複: 'blue',
}

const 字頻選項: { value: 字頻表類型; label: string }[] = [
  { value: '北語簡體字頻', label: '北語簡體' },
  { value: '知乎簡體字頻', label: '知乎簡體' },
  { value: '臺標繁體字頻', label: '臺標繁體' },
  { value: '古籍繁體字頻', label: '古籍繁體' },
  { value: '繁簡聯合字頻', label: '繁簡聯合' },
]

function 百分比(值: number): string {
  return `${值.toFixed(2)}%`
}

/** 一組指標的概覽與明細 */
const 指標面板: React.FC<{ 指標: 連擊指標介面 }> = ({ 指標 }) => {
  // 條長按最大類别歸一，否則 0.17% 那一根在屏幕上等於不存在；數字仍是真實佔比
  const 分類 = [
    ['同指同排', 指標.同指同排率, '#fa8c16'],
    ['同指跨排', 指標.同指跨排率, '#ff4d4f'],
    ['同手異指', 指標.同手異指率, '#faad14'],
    ['同鍵重複', 指標.同鍵重複率, '#1677ff'],
  ] as const
  const 最大率 = Math.max(0.01, ...分類.map(([, 率]) => 率))

  return (
    <>
      <指標格>
        <指標卡>
          <指標名>同指連擊率 SFB</指標名>
          <指標值>{百分比(指標.同指率)}</指標值>
          <指標注>同指不同鍵 ÷ 全部有效鍵對</指標注>
        </指標卡>
        <指標卡>
          <指標名>同手連擊率 HSB</指標名>
          <指標值>{百分比(指標.同手率)}</指標值>
          <指標注>含同指與同鍵重複，拇指不計</指標注>
        </指標卡>
        <指標卡>
          <指標名>同指跨排</指標名>
          <指標值>{百分比(指標.同指跨排率)}</指標值>
          <指標注>同一根手指跨排，最傷手的一類</指標注>
        </指標卡>
        <指標卡>
          <指標名>含同指的常用字</指標名>
          <指標值>{百分比(指標.同指字頻佔比)}</指標值>
          <指標注>含同指的字佔全部輸入的比例</指標注>
        </指標卡>
        <指標卡>
          <指標名>平均碼長</指標名>
          <指標值>{指標.平均碼長.toFixed(2)}</指標值>
          <指標注>只算編碼鍵，不含上屏與選重</指標注>
        </指標卡>
      </指標格>

      <區塊>
        <區塊題>鍵對分類（條長按最大類别歸一，數字爲真實佔比）</區塊題>
        {分類.map(([名稱, 比率, 顔色]) => (
          <條目 key={名稱}>
            <span>{名稱}</span>
            <Progress
              percent={(比率 / 最大率) * 100}
              showInfo={false}
              strokeColor={顔色}
              size="small"
            />
            <數字>{百分比(比率)}</數字>
          </條目>
        ))}
      </區塊>
    </>
  )
}

/** 按手指看同指连击集中在哪根手指 */
const 手指面板: React.FC<{ 分佈: Record<string, number> }> = ({ 分佈 }) => {
  const 最大 = Math.max(1, ...Object.values(分佈))
  const 手指 = 手指顯示順序.filter(f => f !== '双拇指')
  return (
    <區塊>
      <區塊題>同指連擊的手指分佈（每萬字次數）</區塊題>
      {手指.map(f => {
        const 值 = 分佈[f] || 0
        return (
          <條目 key={f}>
            <span>{f}</span>
            <Progress
              percent={(值 / 最大) * 100}
              showInfo={false}
              strokeColor="#ff7875"
              size="small"
            />
            <數字>{值.toFixed(0)}</數字>
          </條目>
        )
      })}
    </區塊>
  )
}

const BigramAnalysisPage: React.FC = () => {
  const [碼表數據] = useAtom(碼表原子狀態)
  const [當前方案] = useAtom(當前方案原子狀態)
  const [字頻表緩存] = useAtom(字頻表緩存原子狀態)
  const [字頻類型, 設置字頻類型] = useAtom(當前字頻表類型原子狀態)
  const [分析結果, 設置分析結果] = useAtom(連擊分析原子狀態)

  const [計算中, 設置計算中] = useState(false)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [類别篩選, 設置類别篩選] = useState<string>('全部')
  const [字例搜索, 設置字例搜索] = useState('')
  const [激活頁籤, 設置激活頁籤] = useState('全碼')

  const 處理後碼表 = 碼表數據 as 處理後的碼表結果介面 | null
  const 當前字頻 = useMemo(() => 字頻表緩存.get(字頻類型) || {}, [字頻表緩存, 字頻類型])

  const 重新計算 = useCallback(() => {
    if (!處理後碼表) {
      設置錯誤信息('請先上傳碼表')
      return
    }
    if (Object.keys(當前字頻).length === 0) {
      設置錯誤信息(`字頻表「${字頻類型}」尚未加載，請稍後重試或換一個來源`)
      return
    }

    設置計算中(true)
    設置錯誤信息(null)
    try {
      const 結果 = 計算連擊分析(處理後碼表.全碼加選重鍵表, 處理後碼表.簡碼加選重鍵表, 當前字頻)
      設置分析結果(結果)
      message.success('連擊分析完成')
    } catch (e) {
      設置錯誤信息(e instanceof Error ? e.message : '計算失敗')
    } finally {
      設置計算中(false)
    }
  }, [處理後碼表, 當前字頻, 字頻類型, 設置分析結果])

  // 進頁時自動算一次；換碼表或換字頻來源後重算
  const 上次計算依據 = useRef<{ 碼表: unknown; 字頻類型: string } | null>(null)
  useEffect(() => {
    if (!處理後碼表 || Object.keys(當前字頻).length === 0) return
    const 上次 = 上次計算依據.current
    if (上次 && 上次.碼表 === 處理後碼表 && 上次.字頻類型 === 字頻類型) return
    上次計算依據.current = { 碼表: 處理後碼表, 字頻類型 }
    重新計算()
  }, [處理後碼表, 字頻類型, 當前字頻, 重新計算])

  const 當前指標 = 激活頁籤 === '全碼' ? 分析結果?.全碼 : 分析結果?.簡碼
  const 當前鍵對 = 激活頁籤 === '全碼' ? 分析結果?.全碼鍵對 : 分析結果?.簡碼鍵對
  const 當前手指 = 激活頁籤 === '全碼' ? 分析結果?.全碼手指同指 : 分析結果?.簡碼手指同指
  const 當前者例 = 激活頁籤 === '全碼' ? 分析結果?.全碼字例 : 分析結果?.簡碼字例

  const 篩選後鍵對 = useMemo(() => {
    const 全部 = 當前鍵對 || []
    return 類别篩選 === '全部' ? 全部 : 全部.filter(項 => 項.類别 === 類别篩選)
  }, [當前鍵對, 類别篩選])

  const 篩選後字例 = useMemo(() => {
    const 全部 = 當前者例 || []
    const 關鍵詞 = 字例搜索.trim()
    if (!關鍵詞) return 全部
    return 全部.filter(項 => 項.字符.includes(關鍵詞) || 項.編碼.includes(關鍵詞))
  }, [當前者例, 字例搜索])

  const 鍵對列: ColumnsType<鍵對統計介面> = [
    {
      title: '鍵對',
      dataIndex: '鍵對',
      width: 110,
      render: (v: string) => <Text code>{v}</Text>,
    },
    {
      title: '類别',
      dataIndex: '類别',
      width: 110,
      render: (v: 鍵對統計介面['類别']) => <Tag color={分類色[v]}>{v}</Tag>,
    },
    {
      title: '每萬字次數',
      dataIndex: '每萬字次數',
      width: 120,
      align: 'right',
      render: (v: number) => v.toFixed(0),
    },
    {
      title: '佔有效鍵對',
      dataIndex: '佔比',
      width: 120,
      align: 'right',
      render: (v: number) => 百分比(v),
    },
  ]

  const 字例列: ColumnsType<連擊字例介面> = [
    { title: '字', dataIndex: '字符', width: 70 },
    {
      title: '編碼',
      dataIndex: '編碼',
      width: 110,
      render: (v: string) => <Text code>{v}</Text>,
    },
    {
      title: '字頻',
      dataIndex: '字頻',
      width: 100,
      align: 'right',
      sorter: (a, b) => a.字頻 - b.字頻,
      render: (v: number) => `${(v * 100).toFixed(3)}%`,
    },
    {
      title: '同指',
      dataIndex: '同指數',
      width: 70,
      align: 'right',
      sorter: (a, b) => a.同指數 - b.同指數,
    },
    {
      title: '同手',
      dataIndex: '同手數',
      width: 70,
      align: 'right',
    },
    {
      title: '連擊片段',
      dataIndex: '片段',
      render: (片段: string[]) => (
        <排版行>
          {片段.map(片段項 => (
            <Tag key={片段項} color={片段項.includes('同指跨排') ? 'red' : 'default'}>
              {片段項}
            </Tag>
          ))}
        </排版行>
      ),
    },
  ]

  return (
    <PageContainer>
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <div>
          <Title level={3} style={{ marginBottom: 4 }}>
            鍵間連擊分析
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            按字頻加權統計相鄰兩鍵落在同一根手指（SFB）或同一隻手（HSB）的比例，
            用來判斷一套碼表打起來「順不順手」。同指跨排是最傷手的一類。
          </Paragraph>
        </div>

        <Space wrap>
          <span>字頻來源</span>
          <Select
            value={字頻類型}
            onChange={v => 設置字頻類型(v)}
            options={字頻選項}
            style={{ width: 150 }}
          />
          <Button
            type="primary"
            icon={<ReloadOutlined />}
            onClick={重新計算}
            loading={計算中}
            disabled={!處理後碼表}
          >
            重新計算
          </Button>
          {當前方案?.元數據?.方案名 && <Text type="secondary">方案：{當前方案.元數據.方案名}</Text>}
        </Space>

        {錯誤信息 && (
          <Alert title={錯誤信息} type="error" closable onClose={() => 設置錯誤信息(null)} />
        )}

        {計算中 && (
          <div style={{ textAlign: 'center', padding: '48px 0' }}>
            <Spin size="large" />
            <p style={{ marginTop: 16 }}>正在統計鍵對…</p>
          </div>
        )}

        {!計算中 && 分析結果 && 當前指標 && (
          <Card>
            <Tabs
              activeKey={激活頁籤}
              onChange={設置激活頁籤}
              items={[
                { key: '全碼', label: '全碼' },
                { key: '簡碼', label: '簡碼' },
              ]}
            />

            <指標面板 指標={當前指標} />
            <手指面板 分佈={當前手指 || {}} />

            <區塊>
              <Space wrap style={{ marginBottom: 10 }}>
                <區塊題 style={{ margin: 0 }}>最傷鍵對</區塊題>
                <Select
                  value={類别篩選}
                  onChange={設置類别篩選}
                  style={{ width: 130 }}
                  options={[
                    { value: '全部', label: '全部類别' },
                    { value: '同指跨排', label: '同指跨排' },
                    { value: '同指同排', label: '同指同排' },
                    { value: '同手異指', label: '同手異指' },
                    { value: '同鍵重複', label: '同鍵重複' },
                  ]}
                />
                <Text type="secondary">
                  先按類别嚴重度、同類别内按次數排序，共 {篩選後鍵對.length} 對
                </Text>
              </Space>
              <Table
                columns={鍵對列}
                dataSource={篩選後鍵對}
                rowKey="鍵對"
                size="small"
                bordered
                pagination={{ pageSize: 15, showSizeChanger: false }}
              />
            </區塊>

            <區塊>
              <Space wrap style={{ marginBottom: 10 }}>
                <區塊題 style={{ margin: 0 }}>含同指連擊的字</區塊題>
                <Input.Search
                  allowClear
                  placeholder="搜索字符或編碼"
                  value={字例搜索}
                  onChange={e => 設置字例搜索(e.target.value)}
                  style={{ width: 220 }}
                />
                <Text type="secondary">按「同指數 × 字頻」排序，取前 300 字</Text>
              </Space>
              <Table
                columns={字例列}
                dataSource={篩選後字例}
                rowKey="字符"
                size="small"
                bordered
                pagination={{ pageSize: 20, showSizeChanger: false }}
              />
            </區塊>
          </Card>
        )}

        {!計算中 && !分析結果 && !錯誤信息 && (
          <Alert title="請先載入碼表與字頻，再點「重新計算」" type="info" showIcon />
        )}

        <Card title="口徑説明" size="small">
          <Paragraph style={{ marginBottom: 6 }}>
            <Text strong>只算編碼鍵</Text>：碼形尾部的 <Text code>_</Text>（首選上屏空格）與
            選重位數字在生成時追加，統計前先剥掉，避免空格與 <Text code>;</Text>
            <Text code>{"'"}</Text> 把同指率算高。
          </Paragraph>
          <Paragraph style={{ marginBottom: 6 }}>
            <Text strong>SFB</Text> 只算「同指不同鍵」；連按兩次同一鍵單列爲
            <Text strong> 同鍵重複</Text>，混進 SFB 會讓不同方案失去可比性。
            <Text strong> HSB</Text> 含同指與同鍵重複，拇指不計。
          </Paragraph>
          <Paragraph style={{ marginBottom: 6 }}>
            <Text strong>加權</Text>：一個字貢獻「字頻 × (碼長 − 1)」個鍵對；
            字頻整表爲空時退化成每字等權。字頻來源可換，五份都隨包預載。
          </Paragraph>
          <Paragraph style={{ marginBottom: 0 }}>
            <Text strong>未識别鍵對</Text>（方案自定義的數字鍵、標點鍵等）單獨計數，
            不進比率分母；「最傷鍵對」先按類别嚴重度、同類别内按次數排序，順序不影響任何比率。
          </Paragraph>
        </Card>
      </Space>
    </PageContainer>
  )
}

export default BigramAnalysisPage
