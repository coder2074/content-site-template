'use client'

// Email magic-link sign-in (server-rendered login builds; static builds alias this
// to SignInFormStatic.tsx). The emailed link opens /sign-in/#token=...: the token
// is in the fragment, so it never reaches a server log, and it's only used when
// this page posts it, so a mail scanner opening the link can't use it up.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { safeNextPath } from '@/lib/signInRedirect'

const NEXT_KEY = 'signInNext'

type Step = 'form' | 'sending' | 'sent' | 'invalid'

// The token in the address the page was opened with, read once (the page removes it right away)
let tokenAtLoad: string | null | undefined
function readTokenAtLoad(): string | null {
  if (tokenAtLoad === undefined) tokenAtLoad = new URLSearchParams(window.location.hash.slice(1)).get('token')
  return tokenAtLoad
}
const subscribeNothing = () => () => {}

export default function SignInForm() {
  const hasToken = useSyncExternalStore(subscribeNothing, () => readTokenAtLoad() !== null, () => false)
  const [verifyFailed, setVerifyFailed] = useState(false)
  const [step, setStep] = useState<Step>('form')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const token = readTokenAtLoad()
    if (!token) return
    // Take the token out of the address bar (and history) straight away
    window.history.replaceState(null, '', window.location.pathname + window.location.search)

    fetch('/auth/verify/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async res => {
        if (res.ok) {
          const next = safeNextPath(window.localStorage.getItem(NEXT_KEY))
          window.localStorage.removeItem(NEXT_KEY)
          window.location.replace(next)
          return
        }
        const body = await res.json().catch(() => null)
        setError(body?.error || 'This sign-in link is invalid or has expired. Ask for a new one.')
        setStep('invalid')
        setVerifyFailed(true)
      })
      .catch(() => {
        setError("Couldn't reach the site. Check your connection and try the link again.")
        setStep('invalid')
        setVerifyFailed(true)
      })
  }, [])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setStep('sending')
    // Where to go after signing in: the link may be opened in another tab, so keep it in localStorage
    const next = new URLSearchParams(window.location.search).get('next')
    if (next) window.localStorage.setItem(NEXT_KEY, safeNextPath(next))
    else window.localStorage.removeItem(NEXT_KEY)
    try {
      const res = await fetch('/auth/request-link/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (res.ok) {
        setStep('sent')
        return
      }
      const body = await res.json().catch(() => null)
      setError(body?.error || "Couldn't send the link. Try again in a minute.")
    } catch {
      setError("Couldn't reach the site. Check your connection and try again.")
    }
    setStep('form')
  }

  const card = 'w-full rounded-2xl shadow-lg p-8'
  const cardStyle = { backgroundColor: 'var(--color-bg-primary, #ffffff)', color: 'var(--color-text-primary)' }
  const muted = { color: 'var(--color-text-secondary)' }

  if (hasToken && !verifyFailed) {
    return (
      <div className={card} style={cardStyle} role="status">
        <p className="text-center">Signing you in…</p>
      </div>
    )
  }

  if (step === 'sent') {
    return (
      <div className={card} style={cardStyle} role="status">
        <h2 className="text-xl font-bold mb-2">Check your email</h2>
        <p style={muted}>
          If <strong>{email}</strong> can sign in to this site, we&apos;ve sent it a sign-in link. The link
          works once and expires in 15 minutes.
        </p>
        <button type="button" className="mt-6 text-sm underline" style={muted} onClick={() => setStep('form')}>
          Use a different email
        </button>
      </div>
    )
  }

  return (
    <form className={card} style={cardStyle} onSubmit={submit}>
      {step === 'invalid' && error && (
        <p className="mb-4 text-sm rounded-xl p-3 bg-red-50 text-red-800" role="alert">{error}</p>
      )}
      <label htmlFor="sign-in-email" className="block text-sm font-semibold mb-2">
        Email address
      </label>
      <input
        id="sign-in-email"
        type="email"
        required
        autoComplete="email"
        value={email}
        onChange={e => setEmail(e.target.value)}
        className="w-full rounded-xl border border-gray-200 px-4 py-3 text-gray-900"
        placeholder="you@example.com"
      />
      {step !== 'invalid' && error && (
        <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>
      )}
      <button
        type="submit"
        disabled={step === 'sending'}
        className="mt-6 w-full rounded-xl py-3 font-semibold hover:opacity-90 disabled:opacity-60"
        style={{ backgroundColor: 'var(--color-button-background, var(--color-primary))', color: 'var(--color-button-text, #ffffff)' }}
      >
        {step === 'sending' ? 'Sending…' : 'Email me a sign-in link'}
      </button>
      <p className="mt-4 text-xs text-center" style={muted}>
        No password needed. We&apos;ll email you a link that signs you in.
      </p>
    </form>
  )
}
