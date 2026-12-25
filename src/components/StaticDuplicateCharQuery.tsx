import { SearchOutlined } from '@ant-design/icons'
import { Button, Card, Empty, Input, Select, Space, Table, Tag, Typography } from 'antd'
import type { TableColumnsType } from 'antd'
import React, { useState } from 'react'
import type { 累積漢字集名稱型别 } from '@/services/charsetService'
import {
  查詢漢字重碼,
  type 碼表類型,
  type 單字重碼查詢,
} from '@/services/staticDuplicateDetailService'
import type { 處理後的碼表結果介面 } from '@/types/index'

const 字集順序: 累積漢字集名稱型别[] = [
  'GB2312',
  '通用規範',
  '常用國字',
  'CJK基本',
  '到CJK擴A',
  '到CJK擴B',
  '到CJK擴C',
  '到CJK擴D',
  '到CJK擴E',
  '到CJK擴F',
  '到CJK擴G',
  '到CJK擴H',
  '到CJK擴I',
  '到CJK擴J',
]

interface Props {
  碼表: 處理後的碼表結果介面 | null
}

/** 靜態重碼頁的漢字查詢區：輸入任意漢字，查其編碼與同碼重碼組 */
export const StaticDuplicateCharQuery: React.FC<Props> = ({ 碼表 }) => {
  const [查詢字串, 設置查詢字串] = useState('')
  const [字集, 設置字集] = useState<累積漢字集名稱型别>('CJK基本')
  const [碼表類型, 設置碼表類型] = useState<碼表類型>('全碼')
  const [結果, 設置結果] = useState<單字重碼查詢[] | null>(null)
  const [查詢中, 設置查詢中] = useState(false)

  const 執行查詢 = async (文本 = 查詢字串, 目標字集 = 字集, 目標碼表類型 = 碼表類型) => {
    if (!碼表 || !文本.trim()) {
      設置結果(null)
      return
    }
    設置查詢中(true)
    try {
      const 目標碼表 = 目標碼表類型 === '全碼' ? 碼表.全碼表 : 碼表.簡碼表
      設置結果(await 查詢漢字重碼(目標碼表, 目標字集, 目標碼表類型, 文本))
    } finally {
      設置查詢中(false)
    }
  }

  const 列定義: TableColumnsType<單字重碼查詢> = [
    {
      title: '漢字',
      dataIndex: '字',
      key: '字',
      width: 80,
      render: (字: string) => <span style={{ fontSize: 18 }}>{字}</span>,
    },
    {
      title: '編碼',
      dataIndex: '編碼',
      key: '編碼',
      width: 120,
      render: (編碼: string | null) =>
        編碼 ? <Typography.Text code>{編碼}</Typography.Text> : '—',
    },
    {
      title: '在字集中',
      key: '在字集中',
      width: 100,
      render: (_, 項) => (項.在字集中 ? '是' : '否'),
    },
    {
      title: '是否重碼',
      key: '是否重碼',
      width: 100,
      render: (_, 項) =>
        項.是否重碼 ? <Tag color="red">重碼</Tag> : <Tag color="green">不重碼</Tag>,
    },
    {
      title: '是否選重',
      key: '是否選重',
      width: 100,
      render: (_, 項) => (項.是否選重 ? <Tag color="gold">選重</Tag> : '—'),
    },
    {
      title: '同碼字',
      dataIndex: '同碼字',
      key: '同碼字',
      render: (同碼字: string[], 項) => (
        <Space size={4} wrap>
          {同碼字.length === 0 ? (
            <Typography.Text type="secondary">—</Typography.Text>
          ) : (
            同碼字.map((字, 索引) => (
              <Button
                key={`${字}-${索引}`}
                type={字 === 項.字 ? 'primary' : 'link'}
                size="small"
                style={{ padding: '0 4px', minWidth: 24, fontSize: 15 }}
                onClick={() => {
                  設置查詢字串(字)
                  void 執行查詢(字)
                }}
              >
                {字}
              </Button>
            ))
          )}
        </Space>
      ),
    },
  ]

  return (
    <Card size="small" title="漢字查詢">
      <Space wrap style={{ marginBottom: 12 }}>
        <Input.Search
          allowClear
          placeholder="輸入漢字，可一次查多個（如：的 是一）"
          value={查詢字串}
          onChange={事件 => 設置查詢字串(事件.target.value)}
          onSearch={文本 => void 執行查詢(文本)}
          style={{ width: 320 }}
          disabled={!碼表}
        />
        <Select
          value={字集}
          onChange={值 => {
            設置字集(值)
            if (結果) void 執行查詢(查詢字串, 值, 碼表類型)
          }}
          options={字集順序.map(名稱 => ({ value: 名稱, label: 名稱 }))}
          style={{ width: 130 }}
          aria-label="查詢字集"
        />
        <Select
          value={碼表類型}
          onChange={值 => {
            設置碼表類型(值)
            if (結果) void 執行查詢(查詢字串, 字集, 值)
          }}
          options={[
            { value: '全碼', label: '全碼' },
            { value: '簡碼', label: '簡碼' },
          ]}
          style={{ width: 90 }}
          aria-label="查詢碼表類型"
        />
        <Button
          type="primary"
          icon={<SearchOutlined />}
          onClick={() => void 執行查詢()}
          loading={查詢中}
          disabled={!碼表 || !查詢字串.trim()}
        >
          查詢
        </Button>
      </Space>
      {結果 ? (
        <Table
          rowKey={(項, 索引) => `${項.字}-${索引}`}
          columns={列定義}
          dataSource={結果}
          size="small"
          bordered
          pagination={結果.length > 20 ? { pageSize: 20 } : false}
          locale={{ emptyText: <Empty description="請輸入要查詢的漢字" /> }}
        />
      ) : (
        <Typography.Text type="secondary">
          {碼表
            ? '輸入漢字查其編碼與同碼重碼組；也可直接點擊下方統計表中的數字查看對應漢字。'
            : '請先在「碼表解析」頁上傳碼表或選擇本機緩存，即可查詢漢字與對應重碼組。'}
        </Typography.Text>
      )}
    </Card>
  )
}
