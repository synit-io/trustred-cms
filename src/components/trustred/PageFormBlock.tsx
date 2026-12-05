import { redirect } from 'next/navigation'

import { PublicForm } from '@/components/trustred/PublicForm'
import {
  getRenderablePublicForm,
  submitConfiguredForm,
  toPublicFormError,
} from '@/lib/trustred/public-forms'
import type { PublicFormReference, PublicFormState } from '@/lib/trustred/public-forms'
import { safeFormRedirectPath } from '@/lib/trustred/form-redirect'
import { toRelationId } from '@/lib/trustred/page-builder'

type Props = {
  block: {
    blockName?: string | null
    eyebrow?: string | null
    form?: number | { id?: number | null } | null
    formMode?: 'custom' | 'preset' | null
    headline: string
    intro?: string | null
    presetKey?: 'contact' | 'join' | null
    successMessage?: string | null
  }
  index: number
  pathname: string
  submittedForm?: string | null
}

export async function PageFormBlock({ block, index, pathname, submittedForm }: Props) {
  const formReference: PublicFormReference | null =
    block.formMode === 'custom'
      ? (() => {
          const formId = toRelationId(block.form)
          return typeof formId === 'number' ? { id: formId, kind: 'custom' as const } : null
        })()
      : {
          key: block.presetKey === 'join' ? 'join' : 'contact',
          kind: 'preset' as const,
        }

  if (!formReference) {
    return (
      <section className="ff-section">
        <div className="site-container">
          <div className="ff-callout ff-callout--warning">
            Für diesen Formular-Block ist noch kein Formular ausgewählt.
          </div>
        </div>
      </section>
    )
  }

  const resolvedFormReference: PublicFormReference = formReference
  const resolvedForm = await getRenderablePublicForm(resolvedFormReference)
  if (!resolvedForm) {
    return (
      <section className="ff-section">
        <div className="site-container">
          <div className="ff-callout ff-callout--warning">
            Das ausgewählte Formular konnte nicht geladen werden.
          </div>
        </div>
      </section>
    )
  }

  const successToken = String(
    block.blockName?.trim() ||
      `form-${formReference.kind === 'preset' ? formReference.key : resolvedForm.form.id}-${index}`,
  )
  const successMessage = block.successMessage?.trim() || resolvedForm.successMessage
  const isSubmitted = submittedForm === successToken

  async function submitAction(
    _state: PublicFormState,
    formData: FormData,
  ): Promise<PublicFormState> {
    'use server'

    let submittedForm: Awaited<ReturnType<typeof submitConfiguredForm>>
    try {
      submittedForm = await submitConfiguredForm(resolvedFormReference, formData)
    } catch (error) {
      // Report validation and throttling problems in the form instead of
      // rendering an error page that throws the visitor's input away.
      return toPublicFormError(error)
    }

    if (submittedForm.confirmationType === 'redirect') {
      const destination = safeFormRedirectPath(submittedForm.redirect?.url)
      if (destination) redirect(destination)
    }
    redirect(`${pathname}?submittedForm=${encodeURIComponent(successToken)}`)
  }

  return (
    <section className="ff-section">
      <div className="site-container grid gap-6">
        <div className="ff-section-head">
          {block.eyebrow ? <p className="ff-kicker">{block.eyebrow}</p> : null}
          <h2 className="text-[clamp(1.8rem,4vw,3.2rem)]">{block.headline}</h2>
          {block.intro ? <p className="text-lg leading-8 text-neutral-700">{block.intro}</p> : null}
        </div>

        <div className="grid gap-4">
          {isSubmitted ? (
            <div className="ff-callout ff-callout--success">{successMessage}</div>
          ) : null}
          <PublicForm
            action={submitAction}
            description={block.intro?.trim() || resolvedForm.description}
            form={resolvedForm.form}
          />
        </div>
      </div>
    </section>
  )
}
