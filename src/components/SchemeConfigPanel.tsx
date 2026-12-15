/**
 * 方案配置面板
 *
 * 從首頁拆出來的彈窗内容：用到 Card / InputNumber / Checkbox 等一組 antd 組件，
 * 只在用户點「配置此方案」時才需要，因此由 HomePage 動態加載，不進首屏 JS。
 */
import { PlusCircleOutlined, PlusOutlined } from '@ant-design/icons'
import { Button, Card, Checkbox, Input, InputNumber, Space, Tag, Typography } from 'antd'
import styled from 'styled-components'
import type { 方案配置介面 } from '@/types/scheme'

const { Text } = Typography
const { TextArea } = Input

const ConfigGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;

  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`

const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`

const FieldLabel = styled(Text)`
  && {
    font-size: 12px;
  }
`

export interface SchemeConfigPanelProps {
  當前方案: 方案配置介面
  /** 輸入框 onChange 時的即時寫入（不更新時間戳） */
  即時設置方案: (方案: 方案配置介面) => void
  /** 失焦時寫入並刷新「更新時間」 */
  更新元數據: (字段名: keyof 方案配置介面['元數據'], 值: string | string[]) => void
  更新方案參數: <K extends keyof 方案配置介面['方案參數']>(
    字段名: K,
    值: 方案配置介面['方案參數'][K]
  ) => void
  更新選重鍵: (位次: string, 按鍵: string) => void
  選重鍵衝突列表: string[]
  删除標籤: (索引: number) => void
  删除鏈接: (索引: number) => void
  打開標籤對話框: () => void
  打開鏈接對話框: () => void
}

export default function SchemeConfigPanel({
  當前方案,
  即時設置方案: 設置當前方案,
  更新元數據,
  更新方案參數,
  更新選重鍵,
  選重鍵衝突列表,
  删除標籤,
  删除鏈接,
  打開標籤對話框,
  打開鏈接對話框,
}: SchemeConfigPanelProps) {
  const 普通字段 = (
    標籤: string,
    字段: '方案名' | '標識符' | '作者' | '版本' | '官網' | '碼表下載鏈接',
    可選 = false
  ) => (
    <Field key={字段}>
      <FieldLabel type="secondary">{標籤}</FieldLabel>
      <Input
        value={(當前方案.元數據[字段] as string) || ''}
        placeholder={可選 ? '可選' : undefined}
        onChange={e =>
          設置當前方案({
            ...當前方案,
            元數據: { ...當前方案.元數據, [字段]: e.target.value },
          })
        }
        onBlur={e => 更新元數據(字段, e.target.value)}
      />
    </Field>
  )

  return (
    <>
      <div>
        <ConfigGrid>
          <Card title="基本信息" size="small">
            <div
              className="responsive-grid"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}
            >
              {普通字段('方案名', '方案名')}
              {普通字段('標識符', '標識符')}
              {普通字段('作者', '作者', true)}
              {普通字段('版本', '版本')}
              <div style={{ gridColumn: 'span 2' }}>
                <Field>
                  <FieldLabel type="secondary">描述</FieldLabel>
                  <TextArea
                    value={當前方案.元數據.描述 || ''}
                    placeholder="可選"
                    rows={2}
                    onChange={e =>
                      設置當前方案({
                        ...當前方案,
                        元數據: { ...當前方案.元數據, 描述: e.target.value },
                      })
                    }
                    onBlur={e => 更新元數據('描述', e.target.value)}
                  />
                </Field>
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <Field>
                  <FieldLabel type="secondary">官網</FieldLabel>
                  <Input
                    value={當前方案.元數據.官網 || ''}
                    placeholder="可選"
                    onChange={e =>
                      設置當前方案({
                        ...當前方案,
                        元數據: { ...當前方案.元數據, 官網: e.target.value },
                      })
                    }
                    onBlur={e => 更新元數據('官網', e.target.value)}
                  />
                </Field>
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <FieldLabel type="secondary">標籤</FieldLabel>
                <Space wrap style={{ marginTop: 6 }}>
                  {(當前方案.元數據.標籤 || []).map((標籤, index) => (
                    <Tag key={index} closable onClose={() => 删除標籤(index)}>
                      {標籤}
                    </Tag>
                  ))}
                  <Tag
                    icon={<PlusCircleOutlined />}
                    style={{ cursor: 'pointer', borderStyle: 'dashed' }}
                    onClick={打開標籤對話框}
                  >
                    添加標籤
                  </Tag>
                </Space>
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <FieldLabel type="secondary">相關資源鏈接</FieldLabel>
                <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(當前方案.元數據.相關資源鏈接 || []).map((鏈接, index) => (
                    <Space.Compact key={index} style={{ width: '100%' }}>
                      <Input
                        value={鏈接}
                        onChange={e => {
                          const 新鏈接 = [...(當前方案.元數據.相關資源鏈接 || [])]
                          新鏈接[index] = e.target.value
                          設置當前方案({
                            ...當前方案,
                            元數據: { ...當前方案.元數據, 相關資源鏈接: 新鏈接 },
                          })
                        }}
                        onBlur={e => {
                          const 新鏈接 = [...(當前方案.元數據.相關資源鏈接 || [])]
                          新鏈接[index] = e.target.value
                          更新元數據('相關資源鏈接', 新鏈接)
                        }}
                      />
                      <Button danger onClick={() => 删除鏈接(index)}>
                        删除
                      </Button>
                    </Space.Compact>
                  ))}
                  <Button type="dashed" icon={<PlusOutlined />} onClick={打開鏈接對話框} block>
                    添加鏈接
                  </Button>
                </div>
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                {普通字段('碼表下載鏈接', '碼表下載鏈接', true)}
              </div>
            </div>
          </Card>

          <Card title="編碼參數" size="small">
            <div
              className="responsive-grid"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}
            >
              <div style={{ gridColumn: 'span 2' }}>
                <Field>
                  <FieldLabel type="secondary">編碼終止指示符（直接連寫，可選）</FieldLabel>
                  <Input
                    value={(當前方案.方案參數.編碼終止指示符列表 || []).join('')}
                    placeholder="例如：aoeiu_"
                    onChange={e =>
                      設置當前方案({
                        ...當前方案,
                        方案參數: {
                          ...當前方案.方案參數,
                          編碼終止指示符列表: e.target.value.trim().split(''),
                        },
                      })
                    }
                    onBlur={e => {
                      const 指示符 = e.target.value.trim().split('')
                      更新方案參數('編碼終止指示符列表', 指示符.length > 0 ? 指示符 : undefined)
                    }}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel type="secondary">最大碼長</FieldLabel>
                <InputNumber
                  value={當前方案.方案參數.最大碼長}
                  min={1}
                  max={10}
                  style={{ width: '100%' }}
                  onChange={值 => 更新方案參數('最大碼長', 值 as number)}
                />
              </Field>
              <Field>
                <FieldLabel type="secondary">碼表選項</FieldLabel>
                <Space size={16} wrap>
                  <Checkbox
                    checked={!!當前方案.方案參數.選重編碼化}
                    onChange={e => 更新方案參數('選重編碼化', e.target.checked)}
                  >
                    選重編碼化
                  </Checkbox>
                  <Checkbox
                    checked={!!當前方案.方案參數.出簡不出全}
                    onChange={e => 更新方案參數('出簡不出全', e.target.checked)}
                  >
                    出簡不出全
                  </Checkbox>
                </Space>
              </Field>
              <div style={{ gridColumn: 'span 2' }}>
                <FieldLabel type="secondary">選重鍵（首選由空格上屏；留空則沿用數字鍵）</FieldLabel>
                <Space size={12} wrap style={{ marginTop: 6 }}>
                  {['2', '3'].map(位次 => (
                    <Space key={位次} size={6}>
                      <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                        第 {位次} 選
                      </Text>
                      <Input
                        value={當前方案.方案參數.選重鍵表?.[位次] ?? ''}
                        maxLength={1}
                        placeholder={位次}
                        style={{ width: 56, textAlign: 'center', fontFamily: 'monospace' }}
                        onChange={e => 更新選重鍵(位次, e.target.value)}
                      />
                    </Space>
                  ))}
                  {選重鍵衝突列表.length > 0 && (
                    <Text type="warning">
                      {選重鍵衝突列表.join('、')} 也出現在編碼裏，實際輸入時會衝突
                    </Text>
                  )}
                </Space>
              </div>
            </div>
          </Card>
        </ConfigGrid>
      </div>

      {/* 只读信息 */}
      <Card title="碼表與時間信息" size="small">
        <div
          className="responsive-grid"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}
        >
          {當前方案.碼表元數據?.總字符數 != null && (
            <Field>
              <FieldLabel type="secondary">總字符數（已解析）</FieldLabel>
              <Input value={當前方案.碼表元數據.總字符數.toLocaleString()} disabled />
            </Field>
          )}
          {當前方案.碼表元數據?.哈希值 && (
            <Field>
              <FieldLabel type="secondary">哈希值（SHA-256）</FieldLabel>
              <Input value={當前方案.碼表元數據.哈希值} disabled />
            </Field>
          )}
          <div style={{ gridColumn: 'span 2' }}>
            <Space wrap size={24}>
              <Text type="secondary">
                創建時間：{new Date(當前方案.元數據.創建時間).toLocaleString('zh-CN')}
              </Text>
              <Text type="secondary">
                更新時間：{new Date(當前方案.元數據.更新時間).toLocaleString('zh-CN')}
              </Text>
            </Space>
          </div>
        </div>
      </Card>
    </>
  )
}
