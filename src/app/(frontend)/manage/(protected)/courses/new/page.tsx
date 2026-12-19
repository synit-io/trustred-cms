import { courseContext } from '../context'
import { CourseEditor } from '../CourseEditor'

export default async function NewCoursePage() {
  const { req, user } = await courseContext(true)
  return <CourseEditor req={req} user={user} />
}
