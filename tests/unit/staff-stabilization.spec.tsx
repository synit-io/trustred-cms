import { CourseForm } from '@/app/(frontend)/manage/(protected)/courses/CourseForm'
import { EditorForm } from '@/components/trustred/editorial/EditorForm'
import { SetupProgress } from '@/app/(frontend)/setup/SetupProgress'
import { cleanup, render, fireEvent, screen, waitFor } from '@testing-library/react'
import { it, vi, afterEach, expect } from 'vitest'
import { LoginForm } from '@/components/trustred/editorial/LoginForm'
import { InitialAdminForm } from '@/app/(frontend)/setup/InitialAdminForm'
import { CourseNavLink } from '@/app/(frontend)/manage/(protected)/courses/CourseNavLink'

vi.mock('next/navigation', () => ({ usePathname: () => '/manage/courses/registrations/12' }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it.each([
  [401, 'Zugangsdaten'],
  [429, '2 Minuten'],
  [403, 'Kein Zugriff'],
  [503, 'derzeit nicht möglich'],
] as const)('announces a safe login failure for HTTP %s', async (status, label) => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(new Response('private', { status, headers: { 'Retry-After': '61' } })),
  )
  render(<LoginForm />)
  const form = screen.getByRole('button').closest('form')!
  expect(form.method).toBe('post')
  const input = form.elements.namedItem('password') as HTMLInputElement
  fireEvent.change(input, { target: { value: 'synthetic-secret' } })
  fireEvent.submit(form)
  const alert = await screen.findByRole('alert')
  expect(input.value).toBe('')
  expect(input.disabled).toBe(false)
  expect(alert.textContent).toContain(label)
  expect(alert.textContent).not.toContain('private')
  await waitFor(() => expect(document.activeElement).toBe(alert))
})

it('preserves the operator name but clears setup secrets after rejection', async () => {
  const { container } = render(
    <InitialAdminForm
      action={async () => ({ name: 'Test', email: 'test@example.test', error: 'Token ungültig' })}
    />,
  )
  const passwords = Array.from(container.querySelectorAll<HTMLInputElement>('input[type=password]'))
  for (const field of passwords) fireEvent.change(field, { target: { value: 'synthetic-input' } })
  fireEvent.submit(container.querySelector('form')!)
  const alert = await screen.findByRole('alert')
  await waitFor(() => expect(document.activeElement).toBe(alert))
  expect(screen.getByDisplayValue('Test')).toBeTruthy()
  expect(screen.getByDisplayValue('test@example.test')).toBeTruthy()
  expect(passwords.every((field) => !field.value)).toBe(true)
})

it('marks only the matching parent section of a nested course route', () => {
  render(
    <>
      <CourseNavLink href="/manage/courses">Übersicht</CourseNavLink>
      <CourseNavLink href="/manage/courses/registrations">Anmeldungen</CourseNavLink>
    </>,
  )
  expect(screen.getByRole('link', { current: 'page' }).textContent).toBe('Anmeldungen')
})

it('keeps a single current step and visible progress after a failed submission', async () => {
  const action = async () => ({ error: 'Token ungültig', email: '', name: '' })
  const { container, rerender } = render(
    <>
      <SetupProgress step="admin" />
      <InitialAdminForm action={action} />
    </>,
  )
  fireEvent.submit(container.querySelector('form')!)
  await screen.findByRole('alert')
  expect(screen.getByRole('listitem', { current: 'step' }).textContent).toContain('Admin')
  const steps = ['admin', 'site', 'contact', 'appearance', 'mail', 'done'] as const
  steps.forEach((step, index) => {
    rerender(<SetupProgress step={step} />)
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(6)
    expect(screen.getByRole('listitem', { current: 'step' })).toBe(items[index])
    items.forEach((item, i) =>
      expect(item.textContent).toContain(
        i < index ? 'abgeschlossen' : i === index ? 'aktuell' : 'ausstehend',
      ),
    )
  })
})

it.each(['payment', 'settings'] as const)(
  'protects changes and focuses recoverable errors in %s',
  async (mode) => {
    let resolve!: (value: string) => void
    const action = vi.fn(
      () =>
        new Promise<string>((done) => {
          resolve = done
        }),
    )
    const field = <input name="note" aria-label="Notiz" />
    const { container } = render(
      mode === 'payment' ? (
        <CourseForm label="Prüfen" action={action}>
          {field}
        </CourseForm>
      ) : (
        <EditorForm className="ff-form-grid" action={action}>
          {field}
          <button>Speichern</button>
        </EditorForm>
      ),
    )
    const form = container.querySelector('form')!
    const note = screen.getByRole('textbox')
    fireEvent.change(note, { target: { value: 'Hinweis' } })
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
    fireEvent.submit(form)
    await screen.findByRole('status')
    fireEvent.submit(form)
    expect(action).toHaveBeenCalledTimes(1)
    resolve('Bitte prüfe die Eingaben.')
    const alert = await screen.findByRole('alert')
    await waitFor(() => expect(document.activeElement).toBe(alert))
    expect(screen.getByDisplayValue('Hinweis')).toBeTruthy()
  },
)

it('recovers keyboard focus and permits retry after throttling and failed transport', async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '60' } }))
    .mockRejectedValueOnce(new Error('synthetic outage'))
    .mockResolvedValueOnce(new Response('', { status: 401 }))
  vi.stubGlobal('fetch', send)
  const { container } = render(<LoginForm />)
  const form = container.querySelector('form')!
  const password = form.elements.namedItem('password') as HTMLInputElement
  for (const label of ['1 Minute', 'erneut', 'Zugangsdaten']) {
    fireEvent.change(password, { target: { value: 'synthetic-secret' } })
    fireEvent.submit(form)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(label))
    expect(password.value).toBe('')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('alert')))
  }
  expect(screen.getByRole('link', { name: 'Passwort vergessen?' }).getAttribute('href')).toBe(
    '/admin/forgot',
  )
})
