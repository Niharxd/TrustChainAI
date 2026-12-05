import {
  ArrowDown, ArrowRight, BadgeCheck, Building2, ExternalLink, FileSearch, Fingerprint,
  GitBranch, History, Layers3, Mail, Menu, ShieldCheck, SlidersHorizontal, UserRound, X,
} from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { Link } from 'react-router-dom'
import { BrandWordmark } from '../components/branding/BrandMark'
import { ThemeToggle } from '../components/ThemeToggle'
import './PublicLandingPage.css'

const currentYear = new Date().getFullYear()
const creatorName = 'Nihar Ranjan Patra'
const creatorLinks = [
  { label: 'GitHub', value: 'github.com/Niharxd', href: 'https://github.com/Niharxd', icon: ExternalLink, external: true },
  { label: 'LinkedIn', value: 'linkedin.com/in/nihar-patra-2277np', href: 'https://www.linkedin.com/in/nihar-patra-2277np/', icon: ExternalLink, external: true },
  { label: 'Email', value: 'niharpatra2277@gmail.com', href: 'mailto:niharpatra2277@gmail.com', icon: Mail, external: false },
]

const workflowSteps = [
  {
    number: '01',
    title: 'Evidence Intelligence',
    description: 'Extract supplier claims, values, dates and source provenance from uploaded documents.',
    icon: FileSearch,
  },
  {
    number: '02',
    title: 'Risk Detection',
    description: 'Identify expired certificates, contradictory claims, missing evidence and unreliable sources.',
    icon: GitBranch,
  },
  {
    number: '03',
    title: 'Decision Intelligence',
    description: 'Generate deterministic, explainable risk assessments and recommendations.',
    icon: ShieldCheck,
  },
  {
    number: '04',
    title: 'Audit & Replay',
    description: 'Preserve historical evidence, policy versions, reviewer actions and decision history.',
    icon: History,
  },
]

const capabilities = [
  {
    title: 'Evidence Relationship Graph',
    description: 'Connect source documents, extracted claims, conflicts, policies and decisions in one traceable view.',
    icon: Layers3,
  },
  {
    title: 'What-If Decision Simulator',
    description: 'Explore hypothetical evidence or policy changes without modifying the original assessment.',
    icon: SlidersHorizontal,
  },
  {
    title: 'Decision Replay',
    description: 'Reconstruct historical assessments from their original evidence and policy snapshots.',
    icon: History,
  },
  {
    title: 'Explainable Risk Assessment',
    description: 'See the deterministic rules and evidence behind each risk contribution and recommendation.',
    icon: BadgeCheck,
  },
  {
    title: 'Tamper-Evident Audit Ledger',
    description: 'Cryptographically link audit records so unauthorized changes can be detected.',
    icon: Fingerprint,
  },
  {
    title: 'Human-Controlled Decisions',
    description: 'Keep approval, review and override authority with procurement reviewers—not AI.',
    icon: UserRound,
  },
]

const principles = [
  { title: 'Evidence-backed', description: 'Claims stay connected to their source and provenance.' },
  { title: 'Explainable', description: 'Deterministic policy rules show how risk is assessed.' },
  { title: 'Human-led', description: 'People retain responsibility for procurement outcomes.' },
  { title: 'Reproducible', description: 'Historical decisions retain the inputs and rules used.' },
]

const graphNodes: Array<{
  label: string
  detail: string
  className: string
  icon: ComponentType<{ size?: number; strokeWidth?: number }>
}> = [
  { label: 'Supplier', detail: 'Organisation profile', className: 'supplier', icon: Building2 },
  { label: 'Documents', detail: 'Submitted evidence', className: 'documents', icon: FileSearch },
  { label: 'Extracted claims', detail: 'Values + provenance', className: 'claims', icon: Layers3 },
  { label: 'Risk signals', detail: 'Gaps + conflicts', className: 'signals', icon: GitBranch },
  { label: 'Policy rules', detail: 'Versioned controls', className: 'policy', icon: ShieldCheck },
  { label: 'Decision', detail: 'Human review', className: 'decision', icon: UserRound },
  { label: 'Audit record', detail: 'Traceable history', className: 'audit', icon: Fingerprint },
]

export function PublicLandingPage() {
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = () => setMenuOpen(false)

  return (
    <div className="landing-page" id="top">
      <a className="landing-skip-link" href="#landing-content">Skip to content</a>
      <header className="landing-header">
        <div className="landing-nav-wrap">
          <Link to="/" className="landing-brand" aria-label="TrustChain AI home">
            <BrandWordmark className="landing-brand-wordmark" />
          </Link>
          <nav
            id="landing-navigation"
            className={`landing-nav-links ${menuOpen ? 'is-open' : ''}`}
            aria-label="Public navigation"
          >
            <a href="#platform" onClick={closeMenu}>Platform</a>
            <a href="#capabilities" onClick={closeMenu}>Capabilities</a>
            <a href="#principles" onClick={closeMenu}>Principles</a>
            <a href="#contact" onClick={closeMenu}>Contact</a>
          </nav>
          <div className="landing-nav-actions">
            <ThemeToggle />
            <Link to="/sign-in" className="landing-sign-in">Sign In</Link>
            <button
              type="button"
              className="landing-menu-toggle"
              aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={menuOpen}
              aria-controls="landing-navigation"
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
        </div>
      </header>

      <main className="landing-content" id="landing-content">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <p className="landing-eyebrow"><span /> Procurement decision intelligence</p>
            <h1 id="landing-title">Every Decision.<br />Every Evidence.<br /><span>Every Reason.</span></h1>
            <p className="landing-hero-description">
              An intelligent procurement decision engine that transforms supplier evidence into explainable, risk-aware and auditable decisions.
            </p>
            <div className="landing-hero-actions">
              <a className="landing-button landing-button-primary" href="#platform">
                Explore Platform <ArrowDown size={16} aria-hidden="true" />
              </a>
              <Link className="landing-button landing-button-secondary" to="/sign-in">
                Sign In <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <p className="landing-human-note"><ShieldCheck size={16} aria-hidden="true" /> AI supports the process. People make the call.</p>
          </div>

          <div className="landing-hero-visual">
            <EvidenceGraph />
          </div>
        </section>

        <div className="landing-flow-strip" aria-label="How TrustChain AI works">
          <span>AI extracts evidence</span><i aria-hidden="true" />
          <span>Rules assess risk</span><i aria-hidden="true" />
          <span>People decide</span>
        </div>

        <section className="landing-section landing-workflow" id="platform" aria-labelledby="workflow-title">
          <div className="landing-section-heading">
            <p className="landing-eyebrow"><span /> One accountable workflow</p>
            <h2 id="workflow-title">From Supplier Evidence<br />to Accountable Decisions</h2>
            <p>Turn scattered supplier documents into a decision trail your team can inspect, explain and revisit.</p>
          </div>
          <div className="landing-workflow-grid">
            {workflowSteps.map(({ number, title, description, icon: Icon }) => (
              <article className="landing-workflow-step" key={number}>
                <div className="landing-step-top"><span>{number}</span><Icon size={19} aria-hidden="true" /></div>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
          <p className="landing-disclaimer">
            AI extracts and interprets evidence. Deterministic rules calculate risk. Final procurement decisions remain under human control.
          </p>
        </section>

        <section className="landing-section landing-capabilities" id="capabilities" aria-labelledby="capabilities-title">
          <div className="landing-section-heading landing-section-heading-row">
            <div>
              <p className="landing-eyebrow"><span /> Built for traceability</p>
              <h2 id="capabilities-title">Decision intelligence,<br />with evidence attached.</h2>
            </div>
            <p>Every signal has context. Every recommendation has a reason. Every reviewer stays in control.</p>
          </div>
          <div className="landing-capability-grid">
            {capabilities.map(({ title, description, icon: Icon }, index) => (
              <article className="landing-capability-card" key={title}>
                <span className="landing-capability-icon"><Icon size={20} strokeWidth={1.7} aria-hidden="true" /></span>
                <span className="landing-capability-index">0{index + 1}</span>
                <h3>{title}</h3>
                <p>{description}</p>
                <span className="landing-card-rule" aria-hidden="true" />
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section landing-principles" id="principles" aria-labelledby="principles-title">
          <div className="landing-principles-heading">
            <p className="landing-eyebrow"><span /> Trust, by design</p>
            <h2 id="principles-title">Accountability is<br />part of the product.</h2>
            <p>Procurement decisions matter. The process should show its work and leave the final authority with people.</p>
            <Link to="/sign-in" className="landing-text-link">Explore your workspace <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          <div className="landing-principle-list">
            {principles.map(({ title, description }, index) => (
              <article className="landing-principle" key={title}>
                <span>0{index + 1}</span>
                <div><h3>{title}</h3><p>{description}</p></div>
                <BadgeCheck size={18} aria-hidden="true" />
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section landing-contact" id="contact" aria-labelledby="contact-title">
          <div className="landing-contact-heading">
            <p className="landing-eyebrow"><span /> Connect</p>
            <h2 id="contact-title">Connect with Nihar.</h2>
            <p>Follow the project or get in touch through any of these profiles.</p>
          </div>
          <div className="landing-contact-card">
            <div className="landing-contact-person">
              <span aria-hidden="true">NP</span>
              <div><h3>{creatorName}</h3><p>TrustChain AI</p></div>
            </div>
            <div className="landing-contact-links">
              {creatorLinks.map(({ label, value, href, icon: Icon, external }) => (
                <a
                  key={label}
                  href={href}
                  target={external ? '_blank' : undefined}
                  rel={external ? 'noopener noreferrer' : undefined}
                  aria-label={`${label}: ${value}`}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span><small>{label}</small><b>{value}</b></span>
                  {external && <ArrowRight size={14} aria-hidden="true" />}
                </a>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-final-cta" aria-labelledby="final-cta-title">
          <div className="landing-cta-glow" aria-hidden="true" />
          <p className="landing-eyebrow"><span /> Make every decision explainable</p>
          <h2 id="final-cta-title">Don't Just Make Decisions.<br /><span>Make Them Accountable.</span></h2>
          <p>Bring evidence, risk intelligence and auditability into one procurement workflow.</p>
          <Link to="/sign-in" className="landing-button landing-button-primary">
            Enter TrustChain AI <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section>
      </main>

      <footer className="landing-footer">
        <Link to="/" className="landing-brand landing-footer-brand" aria-label="TrustChain AI home">
          <BrandWordmark className="landing-brand-wordmark" />
        </Link>
        <p>Evidence-led procurement decisions, made accountable.</p>
        <div className="landing-footer-person">
          <span>{creatorName}</span>
          <nav className="landing-footer-socials" aria-label={`Connect with ${creatorName}`}>
            {creatorLinks.map(({ label, href, icon: Icon, external }) => (
              <a
                key={label}
                href={href}
                target={external ? '_blank' : undefined}
                rel={external ? 'noopener noreferrer' : undefined}
                aria-label={label}
                title={label}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
              </a>
            ))}
          </nav>
        </div>
        <Link to="/sign-in">Sign In</Link>
        <span>© {currentYear} TrustChain AI</span>
      </footer>
    </div>
  )
}

function EvidenceGraph() {
  return (
    <section className="landing-graph-card" aria-label="Evidence relationship graph">
      <div className="landing-graph-heading">
        <div><span className="landing-graph-indicator" /><span>Evidence relationship graph</span></div>
        <span>TRACE · 01</span>
      </div>
      <div
        className="landing-graph-stage"
        role="img"
        aria-label="Supplier connects to documents, extracted claims, risk signals and policy rules, leading to a human decision and audit record."
      >
        <svg className="landing-graph-lines" viewBox="0 0 720 420" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="evidence-flow" x1="0" x2="1" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--violet)" stopOpacity=".25" />
              <stop offset="55%" stopColor="var(--violet)" stopOpacity=".85" />
              <stop offset="100%" stopColor="var(--gold)" stopOpacity=".55" />
            </linearGradient>
          </defs>
          <path d="M201 84 C226 84 256 84 281 84" />
          <path d="M439 84 C464 84 494 84 519 84" />
          <path d="M598 117 C598 137 598 157 598 177" />
          <path d="M519 210 C494 210 464 210 439 210" />
          <path d="M281 210 C256 210 226 210 201 210" />
          <path d="M122 243 C160 282 270 303 360 303" />
        </svg>
        {graphNodes.map(({ label, detail, className, icon: Icon }) => (
          <div className={`landing-graph-node landing-graph-node-${className}`} key={label} aria-hidden="true">
            <span className="landing-graph-node-icon"><Icon size={16} strokeWidth={1.8} /></span>
            <span className="landing-graph-node-copy"><b>{label}</b><small>{detail}</small></span>
            <i />
          </div>
        ))}
      </div>
      <div className="landing-graph-footer"><span>Source</span><i /><span>Reasoning</span><i /><span>Human review</span></div>
    </section>
  )
}
