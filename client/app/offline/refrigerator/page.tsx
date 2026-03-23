import { Suspense } from 'react'
import RefrigeratorPage from './RefrigeratorPage'

export default function Page() {
  return (
    <Suspense>
      <RefrigeratorPage />
    </Suspense>
  )
}