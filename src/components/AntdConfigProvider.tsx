import { App as AntdApp, ConfigProvider } from 'antd'
import zhTW from 'antd/locale/zh_TW'
import React from 'react'

/**
 * Ant Design 配置提供者
 * 应用固化的墨青主题到 Ant Design
 */
export const AntdConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <ConfigProvider
      locale={zhTW}
      theme={{
        token: {
          // 墨青主題主色（青瓷緑加深版）。原 #2a9d8f 對米色底只有 3.3:1、
          // 白字按鈕 3.3:1，都不過 WCAG AA；#1d756b 是 5.4:1 / 5.5:1。
          colorPrimary: '#1d756b',
          colorPrimaryHover: '#166057',
          colorPrimaryActive: '#125249',
          colorLink: '#1d756b',
          colorLinkHover: '#166057',
          colorSuccess: '#15803d',
          colorWarning: '#b45309',
          colorError: '#c0392b',
          colorInfo: '#1d756b',
          colorBgLayout: '#f5f2ea',
          colorBgContainer: '#fffdf8',
          colorText: '#1c2b2d',
          // 次要/三級文字：antd 由 colorText 推導的 alpha 值在米色底上只有 3.1:1，
          // 這裏給成實色，確保小字也 ≥4.5:1
          colorTextSecondary: '#4c5d5a',
          colorTextTertiary: '#667370',
          colorTextQuaternary: '#8a949a',
          colorTextDescription: '#4c5d5a',
          // 邊框：原 #ded8c8 對容器只有 1.4:1，控件輪廓幾乎看不見
          colorBorder: '#a69e88',
          colorBorderSecondary: '#ccc5b2',
          // 全局字體大小（影響所有文字和組件）
          fontSize: 14,
          // 全局行高（文字垂直間距）
          lineHeight: 1.4,
        },
        components: {
          Table: {
            // 表格字體大小（統一應用到所有表格單元格）
            fontSize: 13,

            // 表格單元格 padding（上下、左右）
            cellPaddingBlock: 4,
            cellPaddingInline: 8,

            // 表頭樣式
            headerBg: '#e9e3d3',
            headerColor: '#1c2b2d',
          },
          Menu: {
            // 側欄是深色抽屜：默認 darkItemColor 只有 65% 白，菜單項偏灰
            darkItemColor: 'rgba(255, 255, 255, 0.85)',
            darkItemHoverColor: '#ffffff',
            darkItemHoverBg: 'rgba(255, 255, 255, 0.1)',
            darkItemSelectedColor: '#ffffff',
            darkItemSelectedBg: '#1d756b',
          },
        },
      }}
    >
      <AntdApp>{children}</AntdApp>
    </ConfigProvider>
  )
}
