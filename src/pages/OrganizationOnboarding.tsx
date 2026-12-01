import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowRight, Building2, Check, ShieldCheck } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { useOrganization } from '../app/use-organization'
import { suggestOrganizationSlug } from '../lib/organization-slug'

const organizationSchema = z.object({
  name: z.string().trim().min(1, 'Enter your organization name.').max(160, 'Use 160 characters or fewer.'),
  slug: z.string().trim().toLowerCase()
    .min(1, 'Enter an organization slug.')
    .max(63, 'Use 63 characters or fewer.')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and single hyphens.'),
})

type OrganizationFormValues = z.infer<typeof organizationSchema>

export function OrganizationOnboardingPage({ themeToggle }: { themeToggle: ReactNode }) {
  const { createOrganization } = useOrganization()
  const navigate = useNavigate()
  const [slugEdited, setSlugEdited] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const submittingRef = useRef(false)
  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<OrganizationFormValues>({
    resolver: zodResolver(organizationSchema),
    defaultValues: { name: '', slug: '' },
    mode: 'onBlur',
  })
  const organizationName = watch('name')

  useEffect(() => {
    if (!slugEdited) setValue('slug', suggestOrganizationSlug(organizationName), { shouldValidate: false })
  }, [organizationName, setValue, slugEdited])

  async function submit(values: OrganizationFormValues) {
    if (submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    setSubmitError('')
    try {
      await createOrganization(values.name, values.slug)
      navigate('/', { replace: true })
    } catch (reason) {
      setSubmitError(reason instanceof Error ? reason.message : 'Unable to create the organization. Please try again.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-layout onboarding-layout">
      <section className="auth-aside onboarding-aside">
        <div className="brand-lockup">
          <img src="/branding/trustchain-icon.svg" alt="" className="brand-icon" />
          <span className="brand-name">TrustChain <b>AI</b></span>
        </div>
        <div className="auth-quote">
          <span className="quote-mark">“</span>
          <h1>Build trust<br />into every<br /><em>decision.</em></h1>
          <p>Set up your organization to bring evidence, procurement and accountable decisions together.</p>
          <div className="auth-feature"><ShieldCheck size={17} /><span>Your organization starts with you as its owner.</span></div>
        </div>
        <div className="auth-aside-footer">© {new Date().getFullYear()} TrustChain AI <span>·</span> Decision intelligence</div>
      </section>
      <main className="auth-main onboarding-main">
        <div className="auth-top"><span>SECURE WORKSPACE SETUP</span>{themeToggle}</div>
        <section className="auth-card onboarding-card">
          <span className="auth-eyebrow">ONE LAST STEP</span>
          <h2>Create your organization</h2>
          <p className="auth-description">This will be your private workspace for suppliers, evidence and decisions.</p>
          <div className="onboarding-assurance"><Building2 size={17} /><span>Organization data is isolated from other workspaces.</span><Check size={15} /></div>
          {submitError && <div className="form-message error" role="alert">{submitError}</div>}
          <form className="auth-form onboarding-form" onSubmit={(event) => void handleSubmit(submit)(event)} noValidate>
            <div className="form-field">
              <label htmlFor="organization-name">Organization name</label>
              <input
                id="organization-name"
                autoComplete="organization"
                placeholder="e.g. Northstar Group"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'organization-name-error' : undefined}
                {...register('name')}
              />
              {errors.name && <span className="field-error" id="organization-name-error">{errors.name.message}</span>}
            </div>
            <div className="form-field">
              <label htmlFor="organization-slug">Organization slug</label>
              <div className="slug-input-wrap">
                <span>workspace /</span>
                <input
                  id="organization-slug"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="northstar-group"
                  aria-invalid={Boolean(errors.slug)}
                  aria-describedby={errors.slug ? 'organization-slug-error' : 'organization-slug-hint'}
                  {...register('slug', { onChange: () => setSlugEdited(true) })}
                />
              </div>
              {errors.slug
                ? <span className="field-error" id="organization-slug-error">{errors.slug.message}</span>
                : <span className="field-hint" id="organization-slug-hint">A short identifier for your workspace URL.</span>}
            </div>
            <button className="button button-primary auth-submit" type="submit" disabled={submitting}>
              {submitting ? <><span className="spinner small" />Creating workspace…</> : <>Create organization<ArrowRight size={16} /></>}
            </button>
          </form>
          <p className="onboarding-footnote"><ShieldCheck size={13} /> You’ll be assigned the owner role automatically.</p>
        </section>
        <div className="auth-legal"><ShieldCheck size={13} /> Protected by organization-level access controls.</div>
      </main>
    </div>
  )
}
