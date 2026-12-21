import { useState } from 'react'
import { Layers3 } from 'lucide-react'
import { api } from './api'

export default function SignIn({ onSignIn }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function signIn(event) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true)
    setError('')
    try {
      await api('/login', {
        method: 'POST',
        body: { username: fields.get('username'), password: fields.get('password') },
      })
      form.reset()
      await onSignIn()
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="sign-in">
      <form className="panel sign-in-form" onSubmit={signIn}>
        <span className="brand-icon"><Layers3 size={22} aria-hidden="true" /></span>
        <h1>Project Change Desk</h1>
        <h2>Sign in</h2>
        <label>Username
          <input name="username" autoComplete="username" maxLength={80} required />
        </label>
        <label>Password
          <input name="password" type="password" autoComplete="current-password" maxLength={256} required />
        </label>
        {error && <p className="upload-error" role="alert">{error}</p>}
        <button className="workspace-button primary-button" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </main>
  )
}
