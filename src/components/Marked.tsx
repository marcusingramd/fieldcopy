import { memo } from 'react'
import { color, makeStyles } from '../ui'
import { parts, type Copy } from '../decoder/copy'

const useStyles = makeStyles({
  some: { color: color.tertiary },
  much: { color: color.onTertiaryContainer, backgroundColor: color.tertiaryContainer, borderRadius: '4px' },
})

/** Decoded text, with the characters the model is unsure of marked. */
export const Marked = memo(({ copy }: { copy: Copy }) => {
  const s = useStyles()
  return parts(copy).map(({ text, doubt }, i) =>
    doubt === 'none' ? (
      text
    ) : (
      <span key={i} className={s[doubt]}>
        {text}
      </span>
    ),
  )
})
