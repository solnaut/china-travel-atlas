import type { ThemeConfig, ThemeId } from '../types/atlas'

export type { ThemeId } from '../types/atlas'
export const defaultTheme: ThemeId = 'magazine'
export const themes = {
  magazine: { id: 'magazine', name: '晴川杂志', description: '纸白与黛青', colorScheme: 'light' },
  nightmap: { id: 'nightmap', name: '暗夜星图', description: '夜蓝与冰青', colorScheme: 'dark' },
  song: { id: 'song', name: '千里江山', description: '宣纸与石青', colorScheme: 'light' },
  film: { id: 'film', name: '烟火胶片', description: '暖沙与靛蓝', colorScheme: 'light' },
} satisfies Record<ThemeId, ThemeConfig>

export const themeList = Object.values(themes)
