import { Suspense } from 'react'
import WeightPage from './WeightPage'

export default function Page() {
  return (
    <Suspense>
      <WeightPage />
    </Suspense>
  )
}