/**
 * hanzi-chai 方案 YAML 生成
 *
 * hanzi-chai 的 examples 是「方案配置」而不是码表：analysis/form/encoder/data 等。
 * 这里提供两件事：
 *   ① 运行时从 CDN 抓取官方 examples（第三方数据不进公开仓库）供预览、编辑、下载；
 *   ② 按项目内 `最小方案` 结构生成一份合法骨架，填入当前方案的元信息。
 *
 * 生成物可用 `npx chai validate <文件> --json` 校验，再用 `chai evaluate` 运行。
 */

export interface 示例項 {
  id: string
  名稱: string
  作者?: string
}

/** 仅存 id 与展示名；YAML 正文运行时抓取，不写进公开仓库 */
export const 示例清單: 示例項[] = [
  { id: 'bxm', 名稱: '表形码', 作者: '陈爱文' },
  { id: 'cqkm', 名稱: '超强快码', 作者: '付东升' },
  { id: 'easy', 名稱: '易码', 作者: '小泥巴' },
  { id: 'huma', 名稱: '虎码', 作者: 'ID;Peace B' },
  { id: 'jdh', 名稱: '简单鹤', 作者: '简单男孩' },
  { id: 'longma', 名稱: '龙码', 作者: '晡时之光' },
  { id: 'mswb', 名稱: '米十五笔', 作者: '李明' },
  { id: 'sapphire', 名稱: '蓝宝石', 作者: '秋风' },
  { id: 'shouyou', 名稱: '首右拼音', 作者: '王治阳' },
  { id: 'snow4', 名稱: '冰雪四拼', 作者: '谭淞宸' },
  { id: 'tianma', 名稱: '天码', 作者: '宋天' },
  { id: 'xkjd', 名稱: '星空键道', 作者: '吅吅大山' },
  { id: 'xuma', 名稱: '徐码', 作者: '徐国银' },
  { id: 'yujoy', 名稱: '卿云', 作者: '朱宇浩, 钱多多' },
  { id: 'yuling', 名稱: '灵明', 作者: '朱宇浩' },
  { id: 'yustar', 名稱: '星陈', 作者: '朱宇浩' },
  { id: 'zhangma', 名稱: '张码', 作者: '张建平' },
  { id: 'zhengma', 名稱: '郑码', 作者: '郑易里' },
  { id: 'zhenma', 名稱: '真码', 作者: '命' },
  { id: 'ziyuan', 名稱: '字源', 作者: '彭秀峰' },
]

const 示例地址 = (id: string) => [
  `https://cdn.jsdelivr.net/gh/hjzhjzhjzhjz/hanzi-chai@main/examples/${id}.yaml`,
  `https://raw.githubusercontent.com/hjzhjzhjzhjz/hanzi-chai/main/examples/${id}.yaml`,
  `https://gcore.jsdelivr.net/gh/hjzhjzhjzhjz/hanzi-chai@main/examples/${id}.yaml`,
]

/** 抓一个示例的 YAML 正文；多镜像按顺序回退 */
export async function 取得示例YAML(id: string): Promise<{ 文本: string; 來源: string }> {
  const 錯誤: string[] = []
  for (const 地址 of 示例地址(id)) {
    try {
      const 回應 = await fetch(地址)
      if (!回應.ok) throw new Error(`${回應.status} ${回應.statusText}`)
      const 文本 = await 回應.text()
      if (!/^\s*version:/m.test(文本)) throw new Error('内容不是方案 YAML')
      return { 文本, 來源: 地址 }
    } catch (錯誤項) {
      錯誤.push(錯誤項 instanceof Error ? 錯誤項.message : String(錯誤項))
    }
  }
  throw new Error(`抓取「${id}」失败：${錯誤.join('；')}`)
}

/** 只序列化生成骨架用到的简单值：string / number / null / object / string[] */
function 序列化(值: unknown, 縮進 = 0): string {
  const 空 = ' '.repeat(縮進)
  if (值 === null) return 'null'
  if (typeof 值 === 'number' || typeof 值 === 'boolean') return String(值)
  if (typeof 值 === 'string') return 引用(值)
  if (Array.isArray(值)) {
    if (值.length === 0) return '[]'
    return 值
      .map(項 => {
        const 片段 = 序列化(項, 縮進 + 2)
        if (!片段.includes('\n')) return `${空}- ${片段}`
        const 行 = 片段.split('\n')
        return `${空}- ${行[0]?.trimStart() ?? ''}\n${行.slice(1).join('\n')}`
      })
      .join('\n')
  }
  if (typeof 值 === 'object') {
    const 項 = Object.entries(值 as Record<string, unknown>).filter(([, v]) => v !== undefined)
    if (項.length === 0) return '{}'
    return 項
      .map(([鍵, v]) => {
        const 片段 = 序列化(v, 縮進 + 2)
        if (片段 === '{}' || 片段 === '[]') return `${空}${引用(鍵)}: ${片段}`
        // 陣列必須換行寫成 block sequence，不能跟在 `key:` 後面同一行
        if (片段.includes('\n') || Array.isArray(v)) return `${空}${引用(鍵)}:\n${片段}`
        return `${空}${引用(鍵)}: ${片段}`
      })
      .join('\n')
  }
  return String(值)
}

/** 纯标量：不以数字/布尔开头、不含 YAML 特殊符号，可直接写 */
function 引用(值: string): string {
  if (!值) return "''"
  if (/^(true|false|null|yes|no|on|off|~)$/i.test(值)) return `'${值}'`
  if (/^[-+]?\d/.test(值)) return `'${值}'`
  if (!/^[\w\u3400-\u9fff-]+$/.test(值)) return `'${值.replace(/'/g, "''")}'`
  return 值
}

export interface 骨架選項 {
  方案名: string
  作者?: string
  版本?: string
  描述?: string
  最大碼長?: number
  字母表?: string
}

/**
 * 生成最小合法方案：结构照抄 hanzi-chai `src/project.ts` 的 `最小方案`，
 * sources 按最大码长串成链，form.mapping 先给五个笔画占位（后续按实际字根补全）。
 */
export function 生成最小方案YAML(選項: 骨架選項): string {
  const 最大碼長 = Math.max(1, Math.min(32, 選項.最大碼長 ?? 4))
  const 字母 = 選項.字母表 || 'qwertyuiopasdfghjklzxcvbnm'
  const sources: Record<string, unknown> = { s0: { object: null, next: 's1' } }
  for (let i = 1; i <= 最大碼長; i++) {
    sources[`s${i}`] = {
      object: { type: '字根', rootIndex: i },
      next: i === 最大碼長 ? null : `s${i + 1}`,
    }
  }
  const 配置 = {
    version: '0.4',
    source: null,
    info: {
      name: 選項.方案名 || '新方案',
      ...(選項.作者 ? { author: 選項.作者 } : {}),
      ...(選項.版本 ? { version: 選項.版本 } : {}),
      ...(選項.描述 ? { description: 選項.描述 } : {}),
    },
    data: { character_set: 'general', glyph_sources: ['G'] },
    form: {
      alphabet: 字母,
      mapping: {
        '1': 字母[0] ?? 'a',
        '2': 字母[1] ?? 'b',
        '3': 字母[2] ?? 'c',
        '4': 字母[3] ?? 'd',
        '5': 字母[4] ?? 'e',
      },
    },
    encoder: { max_length: 最大碼長, sources, conditions: {} },
  }
  const 頭 = [
    '# hanzi-chai 方案配置（最小骨架）',
    `# 生成時間：${new Date().toISOString()}`,
    '# 結構依據：hanzi-chai src/project.ts 的 最小方案',
    '# 待補全：form.mapping（字根→鍵）、analysis.customize（字符→字根序列）',
    '# 校驗：npx chai validate <文件> --json',
    '',
  ].join('\n')
  return 頭 + 序列化(配置) + '\n'
}
