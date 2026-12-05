import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrganizationProvider } from '../src/app/organization-context'
import { OrganizationGate } from '../src/app/organization-gate'
import { useOrganization } from '../src/app/use-organization'
import { suggestOrganizationSlug } from '../src/lib/organization-slug'
import { OrganizationOnboardingPage } from '../src/pages/OrganizationOnboarding'

const organizationMocks = vi.hoisted(() => ({
  getCurrentUserOrganizations: vi.fn(),
  createOrganizationForCurrentUser: vi.fn(),
}))

function OrganizationDashboard() {
  const { notice } = useOrganization()
  return <><h1>Organization dashboard</h1>{notice && <p role="status">{notice}</p>}</>
}

vi.mock('../src/app/use-auth', () => ({
  useAuth: () => ({ loading: false, session: { user: { id: 'authenticated-user' } } }),
}))

vi.mock('../src/services/organizations', () => ({
  getCurrentUserOrganizations: organizationMocks.getCurrentUserOrganizations,
  createOrganizationForCurrentUser: organizationMocks.createOrganizationForCurrentUser,
}))

function renderOnboarding() {
  return render(
    <MemoryRouter initialEntries={['/onboarding']}>
      <OrganizationProvider>
        <Routes>
          <Route path="/onboarding" element={<OrganizationOnboardingPage themeToggle={null} />} />
          <Route path="/dashboard" element={<OrganizationDashboard />} />
        </Routes>
      </OrganizationProvider>
    </MemoryRouter>,
  )
}

function renderOrganizationGate(initialEntry: string, organizations: Array<{
  id: string
  name: string
  slug: string
  role: 'owner' | 'admin' | 'analyst' | 'viewer'
}>) {
  organizationMocks.getCurrentUserOrganizations.mockResolvedValue(organizations)
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <OrganizationProvider>
        <Routes>
          <Route path="*" element={
            <OrganizationGate onboarding={<h1>Organization setup</h1>}>
              {({ organization }) => <h1>{organization.name} dashboard</h1>}
            </OrganizationGate>
          } />
        </Routes>
      </OrganizationProvider>
    </MemoryRouter>,
  )
}

describe('organization onboarding', () => {
  afterEach(cleanup)

  beforeEach(() => {
    organizationMocks.getCurrentUserOrganizations.mockResolvedValue([])
    organizationMocks.createOrganizationForCurrentUser.mockReset()
  })

  it('suggests a normalized slug from the organization name', async () => {
    expect(suggestOrganizationSlug('  Café Northstar, Inc.  ')).toBe('cafe-northstar-inc')
    renderOnboarding()

    await userEvent.type(await screen.findByLabelText('Organization name'), 'Northstar Group')
    expect(screen.getByLabelText('Organization slug')).toHaveValue('northstar-group')
  })

  it('sends users without memberships to onboarding', async () => {
    renderOrganizationGate('/suppliers', [])

    expect(await screen.findByRole('heading', { name: 'Organization setup' })).toBeInTheDocument()
  })

  it('sends existing members away from onboarding to their workspace', async () => {
    renderOrganizationGate('/onboarding', [{
      id: 'org-1',
      name: 'Northstar Group',
      slug: 'northstar-group',
      role: 'owner',
    }])

    expect(await screen.findByRole('heading', { name: 'Northstar Group dashboard' })).toBeInTheDocument()
  })

  it('allows editing the suggested slug and redirects after successful creation', async () => {
    const user = userEvent.setup()
    organizationMocks.createOrganizationForCurrentUser.mockResolvedValue({
      status: 'created',
      organizations: [{ id: 'org-1', name: 'Northstar Group', slug: 'northstar', role: 'owner' }],
    })
    renderOnboarding()

    await user.type(await screen.findByLabelText('Organization name'), 'Northstar Group')
    const slug = screen.getByLabelText('Organization slug')
    await user.clear(slug)
    await user.type(slug, 'northstar')
    await user.click(screen.getByRole('button', { name: 'Create organization' }))

    expect(await screen.findByRole('heading', { name: 'Organization dashboard' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Your organization is ready. You are its owner.')
    expect(organizationMocks.createOrganizationForCurrentUser).toHaveBeenCalledWith('Northstar Group', 'northstar')
  })

  it('prevents a second submission while creation is pending', async () => {
    const user = userEvent.setup()
    let finishCreation: ((result: { status: 'created'; organizations: Array<{ id: string; name: string; slug: string; role: 'owner' }> }) => void) | undefined
    organizationMocks.createOrganizationForCurrentUser.mockImplementation(() => new Promise((resolve) => {
      finishCreation = resolve
    }))
    renderOnboarding()

    await user.type(await screen.findByLabelText('Organization name'), 'Northstar Group')
    const submitButton = screen.getByRole('button', { name: 'Create organization' })
    await user.click(submitButton)
    expect(screen.getByRole('button', { name: /creating workspace/i })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /creating workspace/i }))
    expect(organizationMocks.createOrganizationForCurrentUser).toHaveBeenCalledTimes(1)

    finishCreation?.({
      status: 'created',
      organizations: [{ id: 'org-1', name: 'Northstar Group', slug: 'northstar-group', role: 'owner' }],
    })
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Organization dashboard' })).toBeInTheDocument())
  })

  it('shows an RPC failure without clearing the form', async () => {
    const user = userEvent.setup()
    organizationMocks.createOrganizationForCurrentUser.mockRejectedValue(new Error('That slug is already in use.'))
    renderOnboarding()

    await user.type(await screen.findByLabelText('Organization name'), 'Northstar Group')
    await user.click(screen.getByRole('button', { name: 'Create organization' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That slug is already in use.')
    expect(screen.getByLabelText('Organization name')).toHaveValue('Northstar Group')
  })
})
