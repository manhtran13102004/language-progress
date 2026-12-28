import type { Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// Sáng: Rosé Pine Dawn. Tối: Everforest Dark. Claude Desktop tự chọn bộ theo Windows
// (Settings > Appearance phải để "System").
export const { theme, problems } = makeColors({
  label: 'Rosé Pine Dawn / Everforest Dark',
  codeTheme: { light: 'rose-pine-dawn', dark: 'everforest-dark' },
  light: {
    gray: {
      anchors: {
        'surface-0': '#faf4ed',
        'surface-1': '#fffaf3',
        'surface-2': '#fffaf3',
        'text-primary': '#575279',
        'text-secondary': '#625d80',
        'text-muted': '#6e6a86',
      },
    },
    roles: { accent: '#907aa9', danger: '#b4637a', success: '#6d8f89', warning: '#ea9d34', pro: '#286983' },
    git: { added: '#6d8f89', removed: '#b4637a', modified: '#d7827e' },
  },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#2d353b',
        'surface-1': '#323c41',
        'surface-2': '#343f44',
        'surface-3': '#343f44',
        // Sáng hơn chữ gốc #d3c6aa một chút: dùng màu gốc thì Desktop bỏ cả theme vì thiếu tương phản.
        'text-primary': '#e2d8bf',
        'text-secondary': '#d3c6aa',
        'text-muted': '#a6b0a5',
      },
    },
    roles: { accent: '#a7c080', danger: '#e67e80', success: '#83c092', warning: '#dbbc7f', pro: '#d699b6' },
    git: { added: '#a7c080', removed: '#e67e80', modified: '#7fbbb3' },
  },
})

const LOOK: ThemeSetArgs = { colors: theme }

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.theme.set(LOOK)
    return next(e)
  })
}
