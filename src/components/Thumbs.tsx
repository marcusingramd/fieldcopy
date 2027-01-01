import type { ReactNode } from 'react'
import { color, makeStyles, mergeClasses, shape } from '../ui'

const useStyles = makeStyles({
  root: {
    flexShrink: 0,
    width: '96px',
    height: '64px',
    borderRadius: shape.medium,
  },
  primary: { backgroundColor: color.primaryContainer, color: color.onPrimaryContainer },
  secondary: { backgroundColor: color.secondaryContainer, color: color.onSecondaryContainer },
  tertiary: { backgroundColor: color.tertiaryContainer, color: color.onTertiaryContainer },
})

function Thumb({ tone, children }: { tone: 'primary' | 'secondary' | 'tertiary'; children: ReactNode }) {
  const s = useStyles()
  return (
    <svg className={mergeClasses(s.root, s[tone])} viewBox="0 0 96 64" fill="currentColor" aria-hidden="true">
      {children}
    </svg>
  )
}

const letter = { textAnchor: 'middle', fontWeight: 600, fontFamily: 'inherit' } as const

export const LearnThumb = () => (
  <Thumb tone="secondary">
    <text x="48" y="37" fontSize="26" {...letter}>
      A
    </text>
    <rect x="35" y="46" width="6" height="6" rx="3" />
    <rect x="45" y="46" width="18" height="6" rx="3" />
  </Thumb>
)

export const FallingThumb = () => (
  <Thumb tone="tertiary">
    <g fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="54" y="8" width="28" height="13" rx="3" opacity="0.5" />
      <rect x="14" y="22" width="28" height="13" rx="3" opacity="0.75" />
      <rect x="44" y="38" width="28" height="13" rx="3" />
      <path d="M8 56h80" />
    </g>
    <circle cx="68" cy="14.5" r="2" opacity="0.5" />
    <rect x="20" y="26.5" width="9" height="4" rx="2" opacity="0.75" />
    <circle cx="34" cy="28.5" r="2" opacity="0.75" />
    <circle cx="52" cy="44.5" r="2" />
    <rect x="57" y="42.5" width="9" height="4" rx="2" />
  </Thumb>
)

export const WordsThumb = () => (
  <Thumb tone="primary">
    {['C', 'O', 'P', ''].map((c, i) => (
      <g key={i}>
        <text x={18 + i * 20} y="38" fontSize="18" {...letter}>
          {c}
        </text>
        <rect x={11 + i * 20} y="44" width="14" height="2" />
      </g>
    ))}
  </Thumb>
)

export const ReferenceThumb = () => (
  <Thumb tone="secondary">
    {['A', 'B', 'C', 'D', 'E', 'F'].map((c, i) => {
      const x = 12 + (i % 3) * 25
      const y = 9 + Math.floor(i / 3) * 24
      return (
        <g key={c}>
          <rect x={x} y={y} width="22" height="21" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <text x={x + 11} y={y + 15} fontSize="12" {...letter}>
            {c}
          </text>
        </g>
      )
    })}
  </Thumb>
)

export const KeyingThumb = () => (
  <Thumb tone="tertiary">
    <path d="M12 52h72" stroke="currentColor" strokeWidth="2" />
    <rect x="42" y="36" width="8" height="15" opacity="0.6" />
    <path d="M20 26L78 36" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    <rect x="13" y="16" width="18" height="7" rx="3.5" />
    <rect x="20" y="42" width="5" height="9" opacity="0.6" />
  </Thumb>
)

export const SpeedThumb = () => (
  <Thumb tone="secondary">
    <g fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
      <path d="M26 46a22 22 0 0 1 44 0" opacity="0.4" />
      <path d="M48 46 60 30" />
    </g>
    <circle cx="48" cy="46" r="4" />
  </Thumb>
)

export const ShackThumb = () => (
  <Thumb tone="secondary">
    <circle cx="48" cy="32" r="21" fill="none" stroke="currentColor" strokeWidth="2.5" />
    <path d="M48 11a21 21 0 0 1 0 42a30 30 0 0 0 0-42" opacity="0.6" />
    <path d="M27 32h42M31 21h34M31 43h34" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
    <circle cx="38" cy="26" r="3.5" />
  </Thumb>
)

export const LogbookThumb = () => (
  <Thumb tone="primary">
    <rect x="24" y="10" width="48" height="44" rx="5" fill="none" stroke="currentColor" strokeWidth="2.5" />
    {[21, 32, 43].map((y) => (
      <g key={y}>
        <circle cx="34" cy={y} r="2.5" />
        <path d={`M42 ${y}h21`} stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.6" />
      </g>
    ))}
  </Thumb>
)

export const AppsThumb = () => (
  <Thumb tone="secondary">
    <g fill="none" stroke="currentColor" strokeWidth="2.5">
      <rect x="16" y="14" width="44" height="29" rx="4" />
      <rect x="66" y="18" width="18" height="34" rx="4" />
    </g>
    <path d="M28 51h20" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    <circle cx="27" cy="28.5" r="2.5" />
    <rect x="33" y="26" width="16" height="5" rx="2.5" />
    <rect x="72" y="45" width="6" height="2" rx="1" />
  </Thumb>
)

export const ContactsThumb = () => (
  <Thumb tone="primary">
    <path d="M18 12h34a5 5 0 0 1 5 5v12a5 5 0 0 1-5 5H30l-8 7v-7h-4a5 5 0 0 1-5-5V17a5 5 0 0 1 5-5z" opacity="0.6" />
    <path d="M64 24h14a5 5 0 0 1 5 5v12a5 5 0 0 1-5 5h-4v7l-8-7H46a5 5 0 0 1-5-5v-2h12a9 9 0 0 0 9-9z" />
  </Thumb>
)

export const KeyerThumb = () => (
  <Thumb tone="tertiary">
    <rect x="16" y="14" width="64" height="36" rx="4" fill="none" stroke="currentColor" strokeWidth="2.5" />
    {[24, 34, 44, 54, 64].map((x) => (
      <g key={x}>
        <rect x={x} y="22" width="6" height="5" rx="1" />
        <rect x={x} y="30" width="6" height="5" rx="1" opacity="0.6" />
      </g>
    ))}
    <rect x="32" y="39" width="30" height="5" rx="2.5" />
  </Thumb>
)

export const DecoderThumb = () => (
  <Thumb tone="primary">
    <rect x="25" y="14" width="12" height="22" rx="6" />
    <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M20 30a11 11 0 0 0 22 0M31 41v8M25 49h12" />
    </g>
    <text x="65" y="40" fontSize="24" {...letter}>
      A
    </text>
  </Thumb>
)
