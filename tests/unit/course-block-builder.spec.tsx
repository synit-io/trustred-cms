import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { PageBlockBuilder } from '@/components/trustred/editorial/PageBlockBuilder'
import { createDefaultPageBlock } from '@/lib/trustred/page-builder'

afterEach(cleanup)

it('submits ordered choices and visibility controls from the page inspector', () => {
  const { container } = render(
    <form>
      <PageBlockBuilder
        courseOptions={[
          { id: 2, label: 'Erste Hilfe' },
          { id: 7, label: 'Fortbildung' },
        ]}
        initialLayout={[createDefaultPageBlock('courses')]}
      />
    </form>,
  )
  fireEvent.change(screen.getByLabelText(/Kursauswahl/), { target: { value: 'manual' } })
  for (const id of ['7', '2']) {
    fireEvent.change(screen.getByLabelText(/Kurs hinzufügen/), { target: { value: id } })
  }
  fireEvent.click(screen.getByLabelText('Verfügbarkeit anzeigen'))
  const form = new FormData(container.querySelector('form')!)
  expect(form.get('layout.0.selection')).toBe('manual')
  expect(form.get('layout.0.courseIds')).toBe('7,2')
  expect(form.get('layout.0.showAvailability')).toBe('')
  expect(form.get('layout.0.showCatalogueLink')).toBe('on')
})

it('preserves stale selections without offering a picker when disabled', () => {
  const { container } = render(
    <form>
      <PageBlockBuilder
        courseOptions={null}
        initialLayout={[
          {
            blockType: 'courses',
            headline: 'Termine',
            limit: 1,
            selection: 'manual',
            courseIds: '3',
          },
        ]}
      />
    </form>,
  )
  expect(screen.queryByLabelText(/Kurs hinzufügen/)).toBeNull()
  expect(new FormData(container.querySelector('form')!).get('layout.0.courseIds')).toBe('3')
})
