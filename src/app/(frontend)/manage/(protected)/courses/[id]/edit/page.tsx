import { loadCourse } from '../../context'
import { CourseEditor } from '../../CourseEditor'

export default async function EditCoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { req, user, course } = await loadCourse((await params).id, true)
  return <CourseEditor req={req} user={user} course={course} />
}
