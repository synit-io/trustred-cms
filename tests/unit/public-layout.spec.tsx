import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

import { SiteShell } from '@/components/trustred/SiteShell'
import { PublicForm } from '@/components/trustred/PublicForm'
import { PageFormBlock } from '@/components/trustred/PageFormBlock'

const context = vi.hoisted(() => vi.fn())
const getForm = vi.hoisted(() => vi.fn())
vi.mock('@/lib/trustred/editorial', () => ({ getEditorialContext: context }))
vi.mock('@/lib/trustred/courses/settings', () => ({
  getCourseMode: async (payload: { mode: string }) => payload.mode,
}))
vi.mock('@/lib/trustred/public-forms', () => ({ getRenderablePublicForm: getForm }))

it('renders only the permitted landing link on both menus, including revocation and disabled courses', async () => {
  for (const [roles, mode, landing] of [
    [null, 'open', null],
    [['editor'], 'open', '/manage'],
    [['course-viewer'], 'paused', '/manage/courses'],
    [['course-admin'], 'open', '/manage/courses'],
    [['editor', 'course-viewer'], 'open', '/manage'],
    [['course-inactive'], 'open', null],
    [['course-admin'], 'disabled', null],
  ] as const) {
    context.mockResolvedValue({ payload: { mode }, user: roles ? { roles } : null })
    const shell = await SiteShell({ children: null, pathname: '/', settings: { siteName: 'Test' } })
    const root = document.createElement('div')
    root.innerHTML = renderToStaticMarkup(shell)
    expect(
      [...root.querySelectorAll('header a.ff-btn-manage-site')].map((a) => a.getAttribute('href')),
    ).toEqual(landing ? [landing, landing] : [])
  }
})

it.each(['contact', 'join', 'custom'] as const)(
  'shows one introduction and the selected success text for %s forms',
  async (key) => {
    const form = { id: 1, title: 'Formulartitel', fields: [], createdAt: '', updatedAt: '' }
    getForm.mockResolvedValue({
      form,
      description: 'Einführung',
      successMessage: 'Gespeicherte Bestätigung',
    })
    const standalone = renderToStaticMarkup(
      <PublicForm action={async () => ({})} form={form} description="Einführung" />,
    )
    expect(standalone.match(/Einführung/g)).toHaveLength(1)
    expect(standalone.match(/<h2/g)).toHaveLength(1)
    for (const override of [true, false]) {
      const block = await PageFormBlock({
        index: 1,
        pathname: '/test',
        submittedForm: 'test',
        block: {
          blockName: 'test',
          headline: 'Titel',
          ...(key === 'custom' ? { formMode: 'custom' as const, form: 1 } : { presetKey: key }),
          intro: override ? 'Eigene Einführung' : undefined,
          successMessage: override ? 'Eigene Bestätigung' : undefined,
        },
      })
      const html = renderToStaticMarkup(block)
      expect(html.match(/<h2/g)).toHaveLength(1)
      expect(html.match(/Einführung/g)).toHaveLength(1)
      expect(html).toContain(override ? 'Eigene Einführung' : 'Einführung')
      expect(html.match(/Bestätigung/g)).toHaveLength(1)
      expect(html).toContain(override ? 'Eigene Bestätigung' : 'Gespeicherte Bestätigung')
    }
  },
)
