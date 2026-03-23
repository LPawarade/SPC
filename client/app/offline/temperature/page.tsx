import { Suspense } from 'react'
import TemperaturePage from './TemperaturePage'

export default function Page() {
  return (
    <Suspense>
      <TemperaturePage />
    </Suspense>
  )
}