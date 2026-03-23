import { Suspense } from 'react'
import OvenPage from './OvenPage'

export default function Page() {
  return (
    <Suspense>
      <OvenPage />
    </Suspense>
  )
}