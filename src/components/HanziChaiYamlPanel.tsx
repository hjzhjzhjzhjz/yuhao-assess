/**
 * 生成 hanzi-chai 格式方案 YAML 的面板，常驻在码表解析页。
 *
 * 两条路：① 从官方 examples 运行时抓取一个模板（可编辑/下载）；
 *        ② 按当前方案元信息生成最小合法骨架。
 * 第三方 YAML 只在浏览器里过一遍，不写进公开仓库。
 */

import { CopyOutlined, DownloadOutlined, LinkOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Input, message, Select, Space, Spin, Typography } from 'antd'
import { useAtomValue } from 'jotai'
import React, { useMemo, useState } from 'react'

import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 取得示例YAML, 生成最小方案YAML, 示例清單 } from '@/services/hanziChaiYamlService'

const { Text, Paragraph } = Typography
const { TextArea } = Input

const 骨架選項值 = '__skeleton__'

export const 漢字拆方案YAML面板: React.FC = () => {
  const 當前方案 = useAtomValue(當前方案原子狀態)
  const [模板, 設模板] = useState<string>(骨架選項值)
  const [文本, 設文本] = useState(() =>
    生成最小方案YAML({
      方案名: 當前方案?.元數據.方案名 ?? '新方案',
      作者: 當前方案?.元數據.作者,
      版本: 當前方案?.元數據.版本,
      描述: 當前方案?.元數據.描述,
      最大碼長: 當前方案?.方案參數.最大碼長,
    })
  )
  const [載入中, 設載入中] = useState(false)
  const [錯誤, 設錯誤] = useState<string | null>(null)
  const [來源, 設來源] = useState<string | null>(null)

  const 選項 = useMemo(
    () => [
      { value: 骨架選項值, label: '最小骨架（按当前方案生成）' },
      ...示例清單.map(項 => ({
        value: 項.id,
        label: `${項.名稱}（${項.id}）${項.作者 ? ` · ${項.作者}` : ''}`,
      })),
    ],
    []
  )

  const 載入模板 = async (值: string) => {
    設模板(值)
    設錯誤(null)
    設來源(null)
    設文本('')
    if (值 === 骨架選項值) {
      設文本(
        生成最小方案YAML({
          方案名: 當前方案?.元數據.方案名 ?? '新方案',
          作者: 當前方案?.元數據.作者,
          版本: 當前方案?.元數據.版本,
          描述: 當前方案?.元數據.描述,
          最大碼長: 當前方案?.方案參數.最大碼長,
        })
      )
      return
    }
    設載入中(true)
    try {
      const { 文本: 内容, 來源: 抓取來源 } = await 取得示例YAML(值)
      設文本(内容)
      設來源(抓取來源)
    } catch (錯誤項) {
      設錯誤(錯誤項 instanceof Error ? 錯誤項.message : String(錯誤項))
    } finally {
      設載入中(false)
    }
  }

  const 下载 = () => {
    if (!文本) return
    const 檔案名 =
      模板 === 骨架選項值 ? `${當前方案?.元數據.標識符 || 'scheme'}.yaml` : `${模板}.yaml`
    const blob = new Blob([文本], { type: 'text/yaml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 檔案名
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const 複製 = async () => {
    if (!文本) return
    try {
      await navigator.clipboard.writeText(文本)
      message.success('已复制到剪贴板')
    } catch {
      message.warning('复制失败，请手动选中文本复制')
    }
  }

  return (
    <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 16 }}>
      <Space wrap style={{ marginBottom: 8 }}>
        <Text strong>生成 hanzi-chai 方案 YAML</Text>
        <Text type="secondary">hanzi-chai examples · 运行时抓取，不入库</Text>
      </Space>

      <Paragraph type="secondary" style={{ marginBottom: 12 }}>
        examples 是方案配置（analysis / form / encoder），不是码表；可抓取模板后直接编辑、下载，
        或按当前方案生成一份最小合法骨架。生成物可用{' '}
        <Text code>npx chai validate 文件.yaml --json</Text> 校验。
      </Paragraph>

      <Space wrap style={{ marginBottom: 12 }}>
        <Select
          value={模板}
          onChange={value => void 載入模板(value)}
          options={選項}
          style={{ width: 340 }}
          aria-label="方案模板"
        />
        <Button icon={<ReloadOutlined />} onClick={() => void 載入模板(模板)} disabled={載入中}>
          重新载入
        </Button>
        <Button icon={<CopyOutlined />} onClick={() => void 複製()} disabled={!文本}>
          复制
        </Button>
        <Button type="primary" icon={<DownloadOutlined />} onClick={下载} disabled={!文本}>
          下载 YAML
        </Button>
      </Space>

      {載入中 && (
        <Space style={{ marginBottom: 8 }}>
          <Spin size="small" />
          <Text type="secondary">正在从 CDN 抓取示例…</Text>
        </Space>
      )}

      {錯誤 && (
        <Alert
          title="抓取失败"
          description={錯誤}
          type="error"
          showIcon
          closable
          onClose={() => 設錯誤(null)}
          style={{ marginBottom: 8 }}
        />
      )}

      {來源 && (
        <div style={{ marginBottom: 8 }}>
          <Text type="secondary">
            <LinkOutlined /> 来源：
          </Text>
          <Text copyable code style={{ fontSize: 12 }}>
            {來源}
          </Text>
        </div>
      )}

      <TextArea
        value={文本}
        onChange={e => 設文本(e.target.value)}
        placeholder="选择模板后显示 YAML，可直接编辑"
        autoSize={{ minRows: 8, maxRows: 18 }}
        style={{ fontFamily: 'monospace', fontSize: 12 }}
      />
    </div>
  )
}
