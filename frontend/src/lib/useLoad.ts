import { useEffect, useState } from 'react'

export function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function useLoad<T>(load: () => Promise<T>, key = '') {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let current = true
    setError('')
    setData(undefined)
    load().then(value => {
      if (current) setData(value)
    }, reason => {
      if (current) setError(message(reason))
    })
    return () => { current = false }
  }, [key, version])
  return { data, error, retry: () => setVersion(v => v + 1) }
}
