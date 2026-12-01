/// <reference types="bun-types" />

/**
 * 構建時由 Bun.build 的 define 注入環境變量（見 scripts/build-bun.mjs）。
 * 這組接口讓業務代碼的 import.meta.env.* 通過類型檢查。
 */
interface ImportMetaEnv {
  readonly DEV: boolean
  readonly PROD: boolean
  readonly MODE: string
  readonly BASE_URL: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** 允許在 TS 中 side-effect import 靜態資源（Vite/client 移除後由 Bun 側補齊）。 */
declare module '*.css' {
  const 内容: string
  export default 内容
}
declare module '*.png' {
  const 内容: string
  export default 内容
}
declare module '*.svg' {
  const 内容: string
  export default 内容
}
