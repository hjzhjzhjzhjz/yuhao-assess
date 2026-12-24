import { Alert, Collapse, Space, Table, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useAtom } from 'jotai'
import React from 'react'
import { 解析統計原子狀態 } from '@/atoms'
import type { 跳過行樣本 } from '@/services/codeTableService'

const { Text } = Typography

const 原因顔色: Record<跳過行樣本['原因'], string> = {
  無法分列: 'orange',
  非單字: 'blue',
  非漢字: 'purple',
}

const 樣本列: ColumnsType<跳過行樣本> = [
  { title: '行號', dataIndex: '行號', width: 72, align: 'right' },
  {
    title: '原因',
    dataIndex: '原因',
    width: 100,
    render: (值: 跳過行樣本['原因']) => <Tag color={原因顔色[值]}>{值}</Tag>,
  },
  {
    title: '内容',
    dataIndex: '内容',
    render: (值: string) => <Text className="monospace-cell">{值}</Text>,
  },
]

/** 碼表解析的逐行統計：各類跳過原因一目了然，並可展開看具體被跳過的行。 */
export const ParseStatsPanel: React.FC = () => {
  const [統計] = useAtom(解析統計原子狀態)

  if (!統計) return null

  const 跳過 = 統計.空行或註釋 + 統計.無法分列 + 統計.非單字 + 統計.非漢字
  const 收録率 = 統計.總行數 > 0 ? ((統計.有效條目 / 統計.總行數) * 100).toFixed(1) : '0.0'

  return (
    <div>
      <Space wrap size={[12, 8]} style={{ marginBottom: 10 }}>
        <Text strong>解析統計</Text>
        <Tag color="green">有效 {統計.有效條目.toLocaleString()}</Tag>
        <Tag>讀入 {統計.總行數.toLocaleString()} 行</Tag>
        <Tag>收録率 {收録率}%</Tag>
        {統計.空行或註釋 > 0 && <Tag>空行/註釋 {統計.空行或註釋.toLocaleString()}</Tag>}
        {統計.無法分列 > 0 && <Tag color="orange">無法分列 {統計.無法分列.toLocaleString()}</Tag>}
        {統計.非單字 > 0 && <Tag color="blue">詞組(非單字) {統計.非單字.toLocaleString()}</Tag>}
        {統計.非漢字 > 0 && <Tag color="purple">非漢字 {統計.非漢字.toLocaleString()}</Tag>}
      </Space>

      {跳過 > 0 && 統計.跳過樣本.length > 0 && (
        <Collapse
          size="small"
          items={[
            {
              key: 'samples',
              label: `查看被跳過的行樣本（每類最多 12 條，共收集 ${統計.跳過樣本.length} 條）`,
              children: (
                <Table
                  columns={樣本列}
                  dataSource={統計.跳過樣本}
                  rowKey={記録 => `${記録.原因}-${記録.行號}`}
                  size="small"
                  bordered
                  pagination={false}
                  scroll={{ y: 240 }}
                />
              ),
            },
          ]}
        />
      )}

      {跳過 > 0 && 統計.跳過樣本.length === 0 && (
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 8 }}
          title="有跳過行，但這批數據未附帶樣本（舊版解析結果）。重新解析一次即可生成樣本。"
        />
      )}
    </div>
  )
}

export default ParseStatsPanel
