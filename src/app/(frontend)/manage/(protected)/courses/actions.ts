'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { APIError } from 'payload'

import {
  archiveCourse,
  createCourse,
  deleteCourse,
  updateCourse,
} from '@/lib/trustred/courses/lifecycle'
import { courseMutationContext } from './context'

type Command =
  { type: 'create' } | { type: 'update' | 'archive' | 'delete'; id: number; revision: number }

export async function submitCourse(command: Command, _previous: string, form: FormData) {
  const { req } = await courseMutationContext()
  let destination = '/manage/courses'
  try {
    if (command.type === 'create') {
      const course = await createCourse(req, form)
      destination += '/' + course.id
    } else {
      const { id, revision, type } = command
      if (type !== 'update' && form.get('confirm') !== 'on') return 'Bitte bestätige die Aktion.'
      if (type === 'delete') {
        await deleteCourse(req, id, revision)
      } else {
        if (type === 'archive') await archiveCourse(req, id, revision)
        else if (type === 'update') await updateCourse(req, id, revision, form)
        else return 'Unbekannte Aktion.'
        destination += '/' + id
      }
    }
  } catch (error) {
    if (error instanceof APIError && error.status < 500 && error.isPublic) return error.message
    return 'Änderung fehlgeschlagen. Bitte prüfe den aktuellen Kursstand.'
  }
  revalidatePath('/manage/courses', 'layout')
  redirect(destination)
}
