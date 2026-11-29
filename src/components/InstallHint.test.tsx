// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { setLanguage } from '../i18n'
import { InstallHint } from './InstallHint'

beforeEach(() => setLanguage('ru'))

it('tells iPhone users how to install, and to sign in again there', () => {
  render(<InstallHint ios standalone={false} />)
  expect(screen.getByText(/На экран «Домой»/)).toBeInTheDocument()
  expect(screen.getByText(/войдите в аккаунт/i)).toBeInTheDocument()
})

it('is hidden in the installed app and on other devices', () => {
  const a = render(<InstallHint ios standalone />)
  expect(a.container).toBeEmptyDOMElement()
  const b = render(<InstallHint ios={false} standalone={false} />)
  expect(b.container).toBeEmptyDOMElement()
})
