import { expect, test } from 'vitest'
import { fontutilOrigin } from './fontutil'

test('передача шрифта требует явно заданного адреса сервиса', () => {
  expect(fontutilOrigin()).toBe('')
  for (const value of ['', ' ', 'bad', 'file:///tmp', 'http://fonts.example', 'https://foo@fonts.example', 'https://fonts.example/x', 'https://fonts.example?key=test']) {
    expect(fontutilOrigin(value)).toBe('')
  }
  expect(fontutilOrigin('https://fonts.example/')).toBe('https://fonts.example')
  expect(fontutilOrigin('http://localhost:5174')).toBe('http://localhost:5174')
})
