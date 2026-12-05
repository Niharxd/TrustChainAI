import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthPage } from '../src/App'

const authMocks = vi.hoisted(() => ({ useAuth: vi.fn() }))

vi.mock('../src/app/use-auth', () => ({ useAuth: authMocks.useAuth }))

function renderPasswordReset() {
  return render(
    <MemoryRouter initialEntries={['/reset-password']}>
      <Routes>
        <Route path="/reset-password" element={<AuthPage mode="reset-password" />} />
        <Route path="/dashboard" element={<h1>Workspace</h1>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('password recovery', () => {
  afterEach(cleanup)

  it('updates the password from an authenticated recovery session', async () => {
    const user = userEvent.setup()
    const updatePassword = vi.fn().mockResolvedValue(undefined)
    authMocks.useAuth.mockReturnValue({
      connected: true,
      session: { user: { id: 'recovery-user' } },
      updatePassword,
    })
    renderPasswordReset()

    await user.type(screen.getByLabelText('New password'), 'new-secret-123')
    await user.type(screen.getByLabelText('Confirm new password'), 'new-secret-123')
    await user.click(screen.getByRole('button', { name: 'Update password' }))

    expect(updatePassword).toHaveBeenCalledWith('new-secret-123')
    expect(await screen.findByRole('heading', { name: 'Workspace' })).toBeInTheDocument()
  })

  it('rejects mismatched confirmation without calling Supabase', async () => {
    const user = userEvent.setup()
    const updatePassword = vi.fn().mockResolvedValue(undefined)
    authMocks.useAuth.mockReturnValue({
      connected: true,
      session: { user: { id: 'recovery-user' } },
      updatePassword,
    })
    renderPasswordReset()

    await user.type(screen.getByLabelText('New password'), 'new-secret-123')
    await user.type(screen.getByLabelText('Confirm new password'), 'different-secret')
    await user.click(screen.getByRole('button', { name: 'Update password' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The passwords do not match.')
    expect(updatePassword).not.toHaveBeenCalled()
  })
})
