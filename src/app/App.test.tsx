import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import App from './App'

afterEach(() => localStorage.clear())

describe('workspace shell', () => {
  it('shows the uploader and privacy promise', () => {
    window.history.pushState({}, '', '/')
    render(<App />)
    expect(screen.getByText('Drop your file here')).toBeInTheDocument()
    expect(screen.getByText('CSV, TSV, Excel, or JSON')).toBeInTheDocument()
    expect(screen.getByText(/Your data never leaves your browser/)).toBeInTheDocument()
  })

  it('shows the product promise, workflow and a local-processing indicator', () => {
    window.history.pushState({}, '', '/')
    render(<App />)
    expect(screen.getAllByText('EXCEL-AGENT').length).toBeGreaterThan(0)
    expect(screen.getByText('Your Data. Your Browser. Your Control.')).toBeInTheDocument()
    expect(screen.getByText('Upload')).toBeInTheDocument()
    expect(screen.getByText('Understand')).toBeInTheDocument()
    expect(screen.getByText('Review')).toBeInTheDocument()
    expect(screen.getByText('Local only')).toBeInTheDocument()
  })

  it('opens help as a modal dialog and closes it with Escape', () => {
    window.history.pushState({}, '', '/')
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Open help' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveTextContent(/processed locally in your browser/i)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('exposes an accessible three-way appearance control', () => {
    window.history.pushState({}, '', '/')
    render(<App />)
    const group = screen.getByRole('group', { name: 'Appearance' })
    const dark = screen.getByRole('button', { name: /Dark/ })
    expect(group).toBeInTheDocument()
    fireEvent.click(dark)
    expect(dark).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
