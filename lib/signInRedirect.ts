// lib/signInRedirect.ts
// Where to send a visitor after signing in (the page they were on, from ?next=).
// Only same-site paths: anything else goes home, so a crafted link can't
// redirect someone to another site after they sign in.

export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/'
  if (/[\u0000-\u001f]/.test(next)) return '/'
  if (next.startsWith('/sign-in') || next.startsWith('/auth/')) return '/'
  return next
}
