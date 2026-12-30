import { useEffect, useState } from 'react'
import { Text } from '../ui'

/** The licenses of everything in the app. */
export function Licenses() {
  const [text, setText] = useState('')
  useEffect(() => {
    void fetch('./licenses.txt')
      .then((r) => r.text())
      .then(setText)
  }, [])
  return (
    <>
      <Text as="h1" type="title-large">
        Licenses
      </Text>
      <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 }}>{text}</pre>
    </>
  )
}
