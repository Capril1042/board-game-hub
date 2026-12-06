import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { InviteLink } from './InviteLink'

const CODE = 'ABCDEFGHJK'
const COPY_FAILED = 'Couldn’t copy automatically. Select the link above and copy it.'

/** Installs a mock navigator.clipboard (jsdom has none). Removed again after each test. */
function mockClipboard(writeText: (text: string) => Promise<void>) {
  const mock = vi.fn(writeText)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: mock }, configurable: true })
  return mock
}

afterEach(() => {
  // Back to jsdom's default of no Clipboard API.
  Reflect.deleteProperty(navigator, 'clipboard')
})

function linkField(): HTMLInputElement {
  return screen.getByLabelText('Invite link')
}

function copyButton() {
  return screen.getByRole('button', { name: 'Copy invite link' })
}

describe('InviteLink', () => {
  it('shows the full link: the current origin, /g/ and the canonical share code', () => {
    render(<InviteLink shareCode={CODE} />)

    expect(linkField()).toHaveValue(`${window.location.origin}/g/${CODE}`)
    expect(linkField().value).toMatch(/^https?:\/\/[^/]+\/g\/ABCDEFGHJK$/)
  })

  it('shows the link in a labelled, read-only field that can be selected for a manual copy', () => {
    render(<InviteLink shareCode={CODE} />)

    const field = linkField()
    expect(field).toHaveAttribute('readonly')
    expect(field).not.toBeDisabled()

    fireEvent.focus(field)
    expect(field.selectionStart).toBe(0)
    expect(field.selectionEnd).toBe(field.value.length)
  })

  it('has an empty, always-present status region before anything is copied', () => {
    render(<InviteLink shareCode={CODE} />)

    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it('copies the link with the Clipboard API and says "Copied" in the status region', async () => {
    const writeText = mockClipboard(() => Promise.resolve())
    render(<InviteLink shareCode={CODE} />)

    fireEvent.click(copyButton())

    expect(await screen.findByText('Copied')).toBe(screen.getByRole('status'))
    expect(writeText).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/g/${CODE}`)
  })

  it('does not claim success before the clipboard has accepted the text', async () => {
    let accept: () => void = () => undefined
    mockClipboard(
      () =>
        new Promise<void>((resolve) => {
          accept = resolve
        }),
    )
    render(<InviteLink shareCode={CODE} />)

    fireEvent.click(copyButton())
    await Promise.resolve()
    expect(screen.getByRole('status')).toHaveTextContent('')

    accept()
    expect(await screen.findByText('Copied')).toBeInTheDocument()
  })

  it('explains how to copy by hand, and selects the link, when the clipboard refuses', async () => {
    mockClipboard(() => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')))
    render(<InviteLink shareCode={CODE} />)

    fireEvent.click(copyButton())

    expect(await screen.findByText(COPY_FAILED)).toBe(screen.getByRole('status'))
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    const field = linkField()
    expect(field).toHaveValue(`${window.location.origin}/g/${CODE}`)
    expect(field).toHaveFocus()
    expect(field.selectionStart).toBe(0)
    expect(field.selectionEnd).toBe(field.value.length)
  })

  it('falls back to a manual copy when the Clipboard API is missing (e.g. not a secure context)', async () => {
    render(<InviteLink shareCode={CODE} />)

    fireEvent.click(copyButton())

    expect(await screen.findByText(COPY_FAILED)).toBeInTheDocument()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(linkField()).toHaveFocus()
  })

  it('replaces an earlier failure message with "Copied" when a later copy works', async () => {
    let fail = true
    mockClipboard(() => (fail ? Promise.reject(new Error('denied')) : Promise.resolve()))
    render(<InviteLink shareCode={CODE} />)

    fireEvent.click(copyButton())
    expect(await screen.findByText(COPY_FAILED)).toBeInTheDocument()

    fail = false
    fireEvent.click(copyButton())
    expect(await screen.findByText('Copied')).toBeInTheDocument()
    expect(screen.queryByText(COPY_FAILED)).not.toBeInTheDocument()
  })

  it('lets a long link wrap or scroll inside its field rather than widen the card', () => {
    render(<InviteLink shareCode={CODE} />)

    expect(linkField()).toHaveClass('w-full', 'min-w-0')
  })
})
