import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { continueAsGuest, logIn, register, SHORTEST_PASSWORD, useAccount, usernameTaken } from '../account'
import type { Account } from '../account'
import { useWorkspace } from '../store'
import { Button, Field } from '../ui'
import './signin.css'

function Password({ creating, problem }: { creating: boolean; problem?: string }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="signin-password">
      <Field label="Password" problem={problem} hint={creating && !problem ? `At least ${SHORTEST_PASSWORD} characters` : undefined}>
        <input
          name="password"
          type={shown ? 'text' : 'password'}
          autoComplete={creating ? 'new-password' : 'current-password'}
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={problem ? true : undefined}
        />
      </Field>
      <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>
        {shown ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
      </button>
    </div>
  )
}

type Problems = Partial<Record<'name' | 'username' | 'password' | 'form', string>>

export function SignIn({
  creating,
  business,
  from,
  home,
}: {
  creating: boolean
  /** The person opened a link to a business page. */
  business: boolean
  from: string
  /** Where each kind of account goes next. */
  home: (account: Account) => string
}) {
  const navigate = useNavigate()
  const flash = useWorkspace((state) => state.flash)
  const [problems, setProblems] = useState<Problems>({})
  const title = creating ? 'Create your account' : business ? 'Log in to your shop' : 'Log in'

  useEffect(() => {
    document.title = `${title} · LaundryLoop`
  }, [title])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const text = (name: string) => String(fields.get(name) ?? '')
    const [name, username, password] = [text('name').trim(), text('username').trim(), text('password')]
    const found: Problems = {}
    if (creating && !name) found.name = 'Enter your name.'
    if (!username) found.username = 'Enter your username.'
    else if (creating && /\s/.test(username)) found.username = 'Use a username without spaces.'
    else if (creating && usernameTaken(username)) found.username = 'This username is taken. Try another one.'
    if (!password) found.password = 'Enter your password.'
    else if (creating && password.length < SHORTEST_PASSWORD) found.password = `Use at least ${SHORTEST_PASSWORD} characters.`
    if (!Object.keys(found).length) {
      if (creating) register(name, username)
      else if (!logIn(username, password)) found.form = 'That username or password isn’t right. Check them and try again.'
    }
    setProblems(found)
    if (Object.keys(found).length) {
      const first = (['name', 'username', 'password'] as const).find((field) => found[field]) ?? 'password'
      form.querySelector<HTMLInputElement>(`[name=${first}]`)?.focus()
      return
    }
    // The page moves on by itself once the account is set.
    const { account: entered } = useAccount.getState()
    if (entered?.kind === 'customer') flash(creating ? `Welcome, ${entered.name}` : `Welcome back, ${entered.name}`)
  }

  function enterAsGuest() {
    continueAsGuest()
    navigate(home({ kind: 'guest' }), { replace: true })
  }

  return (
    <main className="signin">
      <div className="signin-cover">
        <div className="signin-brand">
          <img src="/laundryloop-light.svg" width="40" height="40" alt="" />
          <strong>LaundryLoop</strong>
        </div>
        <p>Find a free washer before you leave home.</p>
        <div className="signin-art" aria-hidden="true">
          <img src="/art/washer-light.webp" width="350" height="420" alt="" />
          <img src="/art/basket.webp" width="527" height="435" alt="" />
        </div>
        <svg className="signin-edge" viewBox="0 0 390 40" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 22C46 4 104 2 168 13s132 21 222 5V41H0Z" />
        </svg>
      </div>
      <div className="signin-body">
        <form className="signin-form" onSubmit={submit} noValidate>
          <h1>{title}</h1>
          {problems.form && (
            <p className="form-error" role="alert">
              {problems.form}
            </p>
          )}
          {creating && (
            <Field label="Name" problem={problems.name}>
              <input name="name" autoComplete="name" maxLength={35} aria-invalid={problems.name ? true : undefined} />
            </Field>
          )}
          <Field label="Username" problem={problems.username}>
            <input
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={40}
              aria-invalid={problems.username ? true : undefined}
            />
          </Field>
          <Password creating={creating} problem={problems.password} />
          <Button type="submit" variant="primary">
            {creating ? 'Create account' : 'Log in'}
          </Button>
          {!business && (
            <p className="signin-switch">
              {creating ? 'Already have an account?' : 'New to LaundryLoop?'}{' '}
              <Link to={creating ? '/login' : '/register'} replace state={{ from }}>
                {creating ? 'Log in' : 'Register'}
              </Link>
            </p>
          )}
          <div className="signin-or">
            <span>or</span>
          </div>
          <Button onClick={enterAsGuest}>
            Continue as guest
          </Button>
          <p className="signin-note">
            <strong>Own a laundromat?</strong> We give you your account, so there is no need to register. Log in with it to
            see your own shop.
          </p>
        </form>
      </div>
    </main>
  )
}
