import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import App from '../src/App'

describe('application routes and preview', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  afterEach(cleanup)

  it('redirects protected routes to sign-in when no authenticated session exists', async () => {
    render(<MemoryRouter initialEntries={['/suppliers']}><App /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: 'Sign in to your workspace' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Supplier directory' })).not.toBeInTheDocument()
  })

  it('allows navigation through the labelled development preview', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/sign-in']}><App /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: /preview dashboard/i }))
    expect(await screen.findByText('Demo workspace')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Suppliers' }))
    expect(await screen.findByRole('heading', { name: 'Supplier directory' })).toBeInTheDocument()
    expect(screen.getByText(/Demo dataset/)).toBeInTheDocument()
  })

  it('persists theme preference when the theme toggle is used', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/sign-in']}><App /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: 'Switch to light theme' }))
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'light'))
    expect(window.localStorage.getItem('trustchain-theme')).toBe('light')
  })

  it('opens an add-supplier form without pretending to save it', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/?demo=1']}><App /></MemoryRouter>)

    await user.click(screen.getByRole('link', { name: 'Suppliers' }))
    await user.click(screen.getByRole('button', { name: 'Add supplier' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('does not present illustrative conflicts as live evidence intelligence', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/?demo=1']}><App /></MemoryRouter>)

    await user.click(screen.getByRole('link', { name: 'Conflict centre' }))
    expect(await screen.findByText(/organization could not be verified/i)).toBeInTheDocument()
    expect(screen.queryByText('Insurance coverage differs')).not.toBeInTheDocument()
  })
})
