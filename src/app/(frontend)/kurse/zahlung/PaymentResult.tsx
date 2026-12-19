import { CoursePageFallback } from '../CoursePageFallback'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { getPayloadClient } from '@/lib/trustred/cms'
import { resultCookie, resultMessage } from '@/lib/trustred/courses/payment-result'
import { getCourseMode } from '@/lib/trustred/courses/settings'

export async function PaymentResult({ aborted }: { aborted: boolean }) {
  if ((await getCourseMode(await getPayloadClient())) === 'disabled')
    return <CoursePageFallback path={aborted ? 'kurse/zahlung/abbruch' : 'kurse/zahlung/erfolg'} />
  const message = resultMessage((await cookies()).get(resultCookie)?.value, aborted)
  return (
    <>
      <h1 className="text-3xl">Zahlungsstatus</h1>
      <p role="status">
        {message ??
          'Der Zahlungsstatus ist hier nicht verfügbar. Bitte prüfe dein Postfach oder kontaktiere uns, bevor du erneut zahlst.'}
      </p>
      <Link href="/kurse" className="underline">
        Zum Kursangebot
      </Link>
    </>
  )
}
