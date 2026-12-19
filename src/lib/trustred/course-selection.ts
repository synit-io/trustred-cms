// Treat malformed manual selections as empty, never as a request for all courses.
export function parseCourseSelection(value: unknown): number[] {
  if (typeof value !== 'string' || !/^[1-9]\d{0,15}(,[1-9]\d{0,15}){0,11}$/.test(value)) return []
  const ids = value.split(',').map(Number)
  return ids.every(Number.isSafeInteger) && new Set(ids).size === ids.length ? ids : []
}
