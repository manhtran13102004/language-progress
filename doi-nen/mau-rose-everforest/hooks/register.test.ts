import { expect, test } from 'claude-code/testing'

import { checkColors } from './make-colors.js'
import { problems, theme } from './register'

test('Desktop chịu vẽ bộ màu, đủ cả sáng lẫn tối', async () => {
  expect(problems.filter(line => line.startsWith("Desktop won't paint"))).toEqual([])
  expect(checkColors(theme).filter(line => line.startsWith("Desktop won't paint"))).toEqual([])
  expect(Object.keys(theme.inputs).sort()).toEqual(['dark', 'light'])
})
