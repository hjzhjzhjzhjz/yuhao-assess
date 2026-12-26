import { CopyOutlined } from '@ant-design/icons'
import {
  Button,
  Drawer,
  Empty,
  Input,
  Space,
  Spin,
  Statistic,
  Table,
  Tag,
  Typography,
  message,
} from 'antd'
import type { TableColumnsType } from 'antd'
import React, { useEffect, useMemo, useState } from 'react'
import type { 累積漢字集名稱型别 } from '@/services/charsetService'
import {
  計算靜態重碼明細,
  type 碼表類型,
  type 靜態重碼明細,
  type 重碼組明細,
} from '@/services/staticDuplicateDetailService'
import type { 處理後的碼表結果介面 } from '@/types/index'

export type 明細指標 = '重碼字數' | '重碼組數' | '選重個數'

export interface 靜態重碼明細請求 {
  字集名稱: 累積漢字集名稱型别
  碼表類型: 碼表類型
  指標: 明細指標
  數值: number
}

interface Props {
  請求: 靜態重碼明細請求 | null
  碼表: 處理後的碼表結果介面 | null
  關閉: () => void
}

/** 點擊靜態重碼錶格中的數字後，展示該數字對應的漢字明細 */
export const StaticDuplicateDetailDrawer: React.FC<Props> = ({ 請求, 碼表, 關閉 }) => {
  const [明細, 設置明細] = useState<靜態重碼明細 | null>(null)
  const [載入中, 設置載入中] = useState(false)
  const [錯誤, 設置錯誤] = useState<string | null>(null)
  const [篩選, 設置篩選] = useState('')
  const [當前頁, 設置當前頁] = useState(1)
  const [每頁筆數, 設置每頁筆數] = useState(20)

  useEffect(() => {
    設置篩選('')
    設置當前頁(1)
    設置錯誤(null)
    if (!請求 || !碼表) {
      設置明細(null)
      return
    }
    const 目標碼表 = 請求.碼表類型 === '全碼' ? 碼表.全碼表 : 碼表.簡碼表
    let 有效 = true
    設置載入中(true)
    void 計算靜態重碼明細(目標碼表, 請求.字集名稱, 請求.碼表類型)
      .then(結果 => {
        if (有效) 設置明細(結果)
      })
      .catch(原因 => {
        if (有效) 設置錯誤(原因 instanceof Error ? 原因.message : String(原因))
      })
      .finally(() => {
        if (有效) 設置載入中(false)
      })
    return () => {
      有效 = false
    }
  }, [請求, 碼表])

  const 過濾組 = useMemo(() => {
    if (!明細) return []
    const 詞 = 篩選.trim()
    if (!詞) return 明細.重碼組
    return 明細.重碼組.filter(組 => 組.漢字.join('').includes(詞) || 組.編碼.includes(詞))
  }, [明細, 篩選])

  const 複製漢字 = async () => {
    if (!明細) return
    const 字串 = 過濾組
      .map(組 => (請求?.指標 === '選重個數' ? 組.選重字.join('') : 組.漢字.join('')))
      .join('')
    if (!字串) {
      void message.warning('没有可複製的漢字')
      return
    }
    try {
      await navigator.clipboard.writeText(字串)
      void message.success(`已複製 ${字串.length} 個漢字`)
    } catch {
      void message.error('複製失敗，請手動選取')
    }
  }

  const 列定義: TableColumnsType<重碼組明細> = [
    {
      title: '編碼',
      dataIndex: '編碼',
      key: '編碼',
      width: 110,
      render: (編碼: string) => <Typography.Text code>{編碼}</Typography.Text>,
    },
    {
      title: '重碼組漢字',
      dataIndex: '漢字',
      key: '漢字',
      render: (漢字: string[]) => (
        <Space size={2} wrap>
          {漢字.map((字, 索引) => (
            <Tag
              key={`${字}-${索引}`}
              color={
                請求?.指標 === '選重個數' && 索引 > 0 ? 'gold' : 索引 === 0 ? 'blue' : undefined
              }
              style={{ fontSize: 15, marginInlineEnd: 0 }}
            >
              {字}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '選重字',
      dataIndex: '選重字',
      key: '選重字',
      width: 260,
      render: (選重字: string[]) => (
        <Space size={2} wrap>
          {選重字.map((字, 索引) => (
            <span key={`${字}-${索引}`} style={{ fontSize: 16 }}>
              {字}
            </span>
          ))}
        </Space>
      ),
    },
    {
      title: '組内字數',
      key: '組内字數',
      align: 'right',
      width: 100,
      render: (_, 組) => 組.漢字.length,
    },
  ]

  return (
    <Drawer
      open={請求 !== null}
      onClose={關閉}
      width={680}
      title={
        請求
          ? `${請求.字集名稱} · ${請求.碼表類型}${請求.指標}（${請求.數值.toLocaleString()}）`
          : '靜態重碼漢字明細'
      }
      destroyOnClose
    >
      {載入中 ? (
        <Spin tip="正在整理重碼漢字…">
          <div style={{ height: 160 }} />
        </Spin>
      ) : 明細 && 請求 ? (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <Space wrap size="large">
            <Statistic title="重碼組數" value={明細.重碼組數} />
            <Statistic title="重碼字數" value={明細.重碼字數} />
            <Statistic title="選重個數" value={明細.選重個數} />
            <Statistic title="字集内字符數" value={明細.全部字符數} />
          </Space>
          <Typography.Text type="secondary">
            按碼表順序，每組首字視爲默認首選，其餘計入選重個數。點擊數字可查看對應的全部漢字。
          </Typography.Text>
          <Space style={{ width: '100%' }}>
            <Input
              allowClear
              placeholder="按漢字或編碼篩選，例如：的 或 cqii"
              value={篩選}
              onChange={事件 => {
                設置篩選(事件.target.value)
                設置當前頁(1)
              }}
              style={{ width: 280 }}
            />
            <Button
              icon={<CopyOutlined />}
              onClick={() => void 複製漢字()}
              disabled={過濾組.length === 0}
            >
              複製{請求.指標 === '選重個數' ? '選重字' : '重碼字'}
            </Button>
          </Space>
          <Table
            rowKey={組 => 組.編碼}
            columns={列定義}
            dataSource={過濾組}
            size="small"
            bordered
            locale={{ emptyText: <Empty description="没有符合條件的重碼組" /> }}
            pagination={{
              current: 當前頁,
              pageSize: 每頁筆數,
              showSizeChanger: true,
              pageSizeOptions: [20, 50, 100],
              showTotal: 總數 => `共 ${總數.toLocaleString()} 組`,
              onChange: (頁, 大小) => {
                設置當前頁(頁)
                設置每頁筆數(大小)
              },
            }}
          />
        </Space>
      ) : 錯誤 ? (
        <Empty description={`無法載入重碼明細：${錯誤}`} />
      ) : !碼表 ? (
        <Empty description="請先在「碼表解析」頁載入碼表" />
      ) : (
        <Empty description="請先計算靜態重碼數據" />
      )}
    </Drawer>
  )
}
