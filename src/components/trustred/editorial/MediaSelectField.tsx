'use client'

import { useState } from 'react'
import { RelationshipField } from './RelationshipField'
import Link from 'next/link'

import type { Media } from '@/payload-types'

type MediaOption = {
  alt: string
  category: Media['category']
  filename: string
  id: number
  url: string | null
}

type BaseProps = {
  browseHref?: string | null
  hint?: string
  label: string
  options: MediaOption[]
  uploadFields?: {
    altName: string
    captionName: string
    fileName: string
    label?: string
  }
}

type ControlledProps = BaseProps & {
  defaultValue?: never
  name?: never
  onChange: (value: string) => void
  value: string
}

type UncontrolledProps = BaseProps & {
  defaultValue?: number
  name: string
  onChange?: never
  value?: never
}

type Props = ControlledProps | UncontrolledProps

export function MediaSelectField(props: Props) {
  const { browseHref = '/manage/media', hint, label, options } = props
  const isControlled = 'value' in props
  const [local, setLocal] = useState(String(props.defaultValue ?? ''))
  const currentValue = props.value ?? local
  const selected = options.find((option) => String(option.id) === currentValue)
  return (
    <div className="grid gap-4">
      <RelationshipField
        collection="media"
        name={props.name}
        label={label}
        value={currentValue}
        onChange={isControlled ? (props.onChange ?? setLocal) : setLocal}
        options={[
          { label: 'Kein Medium ausgewählt', value: '' },
          ...options.map((option) => ({
            label: '#' + option.id + ' · ' + option.category + ' · ' + option.filename,
            value: String(option.id),
          })),
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-neutral-600">
        <p>{hint || 'Wähle ein vorhandenes Medium aus der Mediathek aus.'}</p>
        {browseHref && (
          <Link className="ff-btn-ghost min-h-9 px-3" href={browseHref}>
            Mediathek öffnen
          </Link>
        )}
      </div>
      {props.uploadFields ? (
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="ff-label">{props.uploadFields.label || 'Neues Medium direkt hochladen'}</p>
          <div className="mt-4 grid gap-4">
            <label>
              Datei
              <input
                accept="image/*"
                className="ff-input"
                name={props.uploadFields.fileName}
                type="file"
              />
            </label>
            <label>
              Alt-Text
              <input
                className="ff-input"
                name={props.uploadFields.altName}
                placeholder="Beschreibender Alternativtext"
              />
            </label>
            <label>
              Caption
              <textarea className="ff-input" name={props.uploadFields.captionName} rows={3} />
            </label>
          </div>
          <p className="mt-3 text-sm leading-7 text-neutral-600">
            Wenn hier eine Datei gewählt wird, wird sie beim Speichern hochgeladen und ersetzt die
            aktuelle Auswahl in diesem Feld.
          </p>
        </div>
      ) : null}
      {selected ? (
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
          <div className="flex flex-wrap items-start gap-4">
            {selected.url ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  loading="lazy"
                  decoding="async"
                  alt={selected.alt}
                  className="h-24 w-24 rounded-2xl object-cover"
                  src={selected.url}
                />
              </>
            ) : null}
            <div className="grid gap-1 text-sm text-neutral-700">
              <p className="font-semibold text-neutral-900">
                #{selected.id} · {selected.filename}
              </p>
              <p>Kategorie: {selected.category}</p>
              <p>{selected.alt || 'Kein Alt-Text hinterlegt.'}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-4 text-sm text-neutral-600">
          {currentValue ? 'Medium #' + currentValue : 'Noch kein Medium ausgewählt.'}
        </div>
      )}
    </div>
  )
}
