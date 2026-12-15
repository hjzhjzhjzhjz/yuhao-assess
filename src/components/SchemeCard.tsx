/**
 * 方案卡片
 *
 * 首頁本地方案與預設方案共用的卡片：名稱、當前徽標、描述、標籤、作者/版本與操作按鈕。
 * 兩邊差别只在操作列表與作者缺省值，由調用方傳入。
 */
import { CheckCircleFilled, UserOutlined } from '@ant-design/icons'
import { Button, Popconfirm, Space, Tag, Tooltip } from 'antd'
import type { ReactNode } from 'react'
import styled from 'styled-components'
import type { 方案配置介面 } from '@/types/scheme'

const CardRoot = styled.button<{ $active: boolean }>`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  min-height: 138px;
  padding: 16px;
  text-align: left;
  cursor: pointer;
  border: 1.5px solid
    ${p => (p.$active ? 'var(--color-primary)' : 'var(--color-border-primary)')};
  border-radius: var(--radius-lg);
  background: ${p => (p.$active ? 'var(--color-primary-light)' : 'var(--color-bg-card)')};
  box-shadow: ${p => (p.$active ? '0 4px 14px rgba(29, 117, 107,0.16)' : 'var(--shadow-sm)')};
  transition: all var(--transition-base);

  &:hover:not(:disabled) {
    border-color: var(--color-primary);
    transform: translateY(-2px);
    box-shadow: var(--shadow-md);
  }

  &:disabled {
    cursor: default;
    opacity: 0.7;
  }

  @media (max-width: 768px) {
    min-height: 120px;
    padding: 12px;
  }
`

const CardTop = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  gap: 8px;
`

const SchemeName = styled.span`
  font-size: 17px;
  font-weight: 700;
  color: var(--color-text-primary);
  line-height: 1.2;
`

const ActiveBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-primary);
  white-space: nowrap;
`

const SchemeDesc = styled.span`
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  font-size: 13px;
  color: var(--color-text-secondary);
  line-height: 1.4;
  min-height: 36px;
`

const CardFoot = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin-top: auto;
  gap: 8px;
`

const Author = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--color-text-secondary);
`

const Version = styled.span`
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--color-text-tertiary);
`

const TagRow = styled.div`
  display: flex;
  flex-wrap: nowrap;
  gap: 4px;
  max-width: 100%;
  overflow: hidden;
  min-height: 20px;

  .ant-tag {
    margin: 0;
    font-size: 11px;
    line-height: 18px;
    padding: 0 6px;
    flex-shrink: 0;
  }
`

const CardActions = styled.div`
  display: flex;
  gap: 2px;
  opacity: 0;
  transition: opacity var(--transition-fast);

  ${CardRoot}:hover & {
    opacity: 1;
  }

  @media (hover: none) {
    opacity: 1;
  }
`

export interface SchemeCardAction {
  key: string
  title: string
  icon: ReactNode
  onClick: () => void
  danger?: boolean
  /** 提供時按鈕外包 Popconfirm，確認後才執行 onClick */
  confirm?: string
}

export interface SchemeCardProps {
  方案: 方案配置介面
  活化: boolean
  禁用?: boolean
  作者缺省?: string
  操作: SchemeCardAction[]
  onClick: () => void
}

export default function SchemeCard({
  方案,
  活化,
  禁用 = false,
  作者缺省 = '佚名',
  操作,
  onClick,
}: SchemeCardProps) {
  const 元數據 = 方案.元數據

  return (
    <CardRoot type="button" $active={活化} disabled={禁用} onClick={onClick} aria-pressed={活化}>
      <CardTop>
        <SchemeName>{元數據.方案名}</SchemeName>
        {活化 && (
          <ActiveBadge>
            <CheckCircleFilled /> 當前
          </ActiveBadge>
        )}
      </CardTop>
      {元數據.描述 && <SchemeDesc>{元數據.描述}</SchemeDesc>}
      {!!元數據.標籤?.length && (
        <TagRow>
          {元數據.標籤.slice(0, 3).map(標籤 => (
            <Tag key={標籤} color={活化 ? 'cyan' : undefined}>
              {標籤}
            </Tag>
          ))}
        </TagRow>
      )}
      <CardFoot>
        <Author>
          <UserOutlined /> {元數據.作者 || 作者缺省}
        </Author>
        <Space size={4}>
          {元數據.版本 && <Version>{元數據.版本}</Version>}
          <CardActions>
            {操作.map(動作 => {
              const 按鈕 = (
                <Button
                  key={動作.key}
                  type="text"
                  size="small"
                  icon={動作.icon}
                  danger={動作.danger}
                  disabled={禁用}
                  onClick={e => {
                    e.stopPropagation()
                    動作.onClick()
                  }}
                />
              )
              const 帶提示 = (
                <Tooltip key={動作.key} title={動作.title}>
                  {按鈕}
                </Tooltip>
              )
              return 動作.confirm ? (
                <Popconfirm
                  key={動作.key}
                  title={動作.confirm}
                  onConfirm={e => {
                    e?.stopPropagation()
                    動作.onClick()
                  }}
                >
                  {帶提示}
                </Popconfirm>
              ) : (
                帶提示
              )
            })}
          </CardActions>
        </Space>
      </CardFoot>
    </CardRoot>
  )
}
