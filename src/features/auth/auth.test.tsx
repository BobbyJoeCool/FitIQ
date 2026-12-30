import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as data from '../../lib/data'
import { renderRoute } from '../../test/renderRoute'
import { DEMO_LOGIN, isDemoAccount } from './demo'

vi.mock('../../lib/data')

const alex = { id: 'user-a', email: 'a@example.com' }
const demo = { id: 'user-demo', email: DEMO_LOGIN.email }

beforeEach(() => {
  vi.mocked(data.onAuthChange).mockReturnValue(() => {})
  vi.mocked(data.listMyPlans).mockResolvedValue([])
  vi.mocked(data.listFinishedWorkoutDates).mockResolvedValue([])
  vi.mocked(data.getLatestWeighIn).mockResolvedValue(null)
  vi.mocked(data.getInProgressSession).mockResolvedValue(null)
  vi.mocked(data.listSessions).mockResolvedValue({ items: [], hasMore: false })
  vi.mocked(data.listCardio).mockResolvedValue({ items: [], hasMore: false })
  vi.mocked(data.listCardioSince).mockResolvedValue([])
  vi.mocked(data.checkConnection).mockResolvedValue({ ok: true, serverTime: 'now' })
  vi.mocked(data.getMyProfile).mockResolvedValue(null)
})

describe('auth states', () => {
  it('shows a loading state while the stored session is read', () => {
    vi.mocked(data.getCurrentUser).mockReturnValue(new Promise(() => {}))
    renderRoute('/')
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
  })

  it('sends signed-out users to sign-in from any screen', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    const { router } = renderRoute('/plans')
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })

  it('offers no public registration', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    renderRoute('/sign-in')
    await screen.findByRole('button', { name: 'Sign in' })
    expect(screen.queryByText(/sign up|create account|register/i)).not.toBeInTheDocument()
  })

  it('signs in and returns to the screen the user asked for', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    vi.mocked(data.signIn).mockResolvedValue(alex)
    const user = userEvent.setup()
    const { router } = renderRoute('/plans')

    await user.type(await screen.findByLabelText('Email'), ' a@example.com ')
    await user.type(screen.getByLabelText('Password'), 'pw')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Plans' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/plans')
    expect(data.signIn).toHaveBeenCalledWith('a@example.com', 'pw')
  })

  it('shows the error when sign-in fails', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    vi.mocked(data.signIn).mockRejectedValue(
      new Error('That email and password do not match an account.'),
    )
    const user = userEvent.setup()
    renderRoute('/sign-in')

    await user.type(await screen.findByLabelText('Email'), 'a@example.com')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('do not match')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('keeps a stored session across a reload', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(alex)
    renderRoute('/cardio')
    expect(await screen.findByRole('heading', { name: 'Cardio' })).toBeInTheDocument()
  })

  it('signs out back to the sign-in screen', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValueOnce(alex).mockResolvedValue(null)
    vi.mocked(data.signOut).mockResolvedValue()
    const user = userEvent.setup()
    const { router } = renderRoute('/settings')

    await user.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    expect(data.signOut).toHaveBeenCalledWith('global')
  })

  it('a signed-in user visiting sign-in goes to the dashboard', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(alex)
    renderRoute('/sign-in')
    expect(await screen.findByRole('heading', { name: 'Hi, a@example.com' })).toBeInTheDocument()
  })
})

describe('the demo', () => {
  it('opens with one tap on the sign-in screen', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    vi.mocked(data.signIn).mockResolvedValue(demo)
    renderRoute('/sign-in')
    await userEvent.click(await screen.findByRole('button', { name: 'Try the demo' }))
    expect(await screen.findByRole('heading', { name: /^Hi, / })).toBeInTheDocument()
    expect(data.signIn).toHaveBeenCalledWith(DEMO_LOGIN.email, DEMO_LOGIN.password)
  })

  it('explains when it cannot be opened, and leaves the form usable', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    vi.mocked(data.signIn).mockRejectedValue(new Error('That email and password do not match.'))
    renderRoute('/sign-in')
    await userEvent.click(await screen.findByRole('button', { name: 'Try the demo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("The demo isn't available")
    expect(screen.getByRole('button', { name: 'Try the demo' })).toBeEnabled()
  })

  it('opens from /demo, signing in once', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    vi.mocked(data.signIn).mockClear().mockResolvedValue(demo)
    const { router } = renderRoute('/demo')
    expect(await screen.findByRole('heading', { name: /^Hi, / })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
    expect(data.signIn).toHaveBeenCalledOnce()
  })

  it('offers a retry when /demo fails', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    vi.mocked(data.signIn).mockRejectedValueOnce(new Error('down')).mockResolvedValue(demo)
    renderRoute('/demo')
    expect(await screen.findByRole('alert')).toHaveTextContent("The demo isn't available")
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: /^Hi, / })).toBeInTheDocument()
  })

  it('leaves someone who is already signed in on their own account', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(alex)
    vi.mocked(data.signIn).mockClear()
    renderRoute('/demo')
    expect(await screen.findByRole('heading', { name: 'Hi, a@example.com' })).toBeInTheDocument()
    expect(data.signIn).not.toHaveBeenCalled()
  })

  it("signs out only this visitor, not everyone's demo", async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValueOnce(demo).mockResolvedValue(null)
    vi.mocked(data.signOut).mockResolvedValue()
    renderRoute('/settings')
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    await screen.findByRole('button', { name: 'Sign in' })
    expect(data.signOut).toHaveBeenLastCalledWith('local')
  })

  it('starts on the dashboard, not on a private screen the visitor first asked for', async () => {
    vi.mocked(data.getCurrentUser).mockResolvedValue(null)
    vi.mocked(data.signIn).mockResolvedValue(demo)
    const { router } = renderRoute('/plans/someone-elses-plan')
    await userEvent.click(await screen.findByRole('button', { name: 'Try the demo' }))
    expect(await screen.findByRole('heading', { name: /^Hi, / })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
  })

  it('keeps a visitor who comes back before the sign-out has finished', async () => {
    let announce: Parameters<typeof data.onAuthChange>[0] = () => {}
    vi.mocked(data.onAuthChange).mockImplementation((listener) => {
      announce = listener
      return () => {}
    })
    let finishSignOut = () => {}
    vi.mocked(data.signOut).mockReturnValue(new Promise((resolve) => (finishSignOut = resolve)))
    vi.mocked(data.getCurrentUser).mockResolvedValue(demo)
    vi.mocked(data.signIn).mockResolvedValue(demo)
    renderRoute('/settings')
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

    // Supabase says the session is gone while its request is still on the way.
    act(() => announce(null))
    await userEvent.click(await screen.findByRole('button', { name: 'Try the demo' }))
    expect(await screen.findByRole('heading', { name: /^Hi, / })).toBeInTheDocument()
    await act(async () => finishSignOut())
    expect(screen.getByRole('heading', { name: /^Hi, / })).toBeInTheDocument()
  })

  it.each([
    [DEMO_LOGIN.email, true],
    [DEMO_LOGIN.email.toUpperCase(), true],
    ['demo@example.org', false],
    [undefined, false],
  ])('recognizes only the demo account: %s', (email, expected) => {
    expect(isDemoAccount(email)).toBe(expected)
  })
})
