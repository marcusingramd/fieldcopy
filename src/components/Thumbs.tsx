import type { ReactNode } from 'react'
import { makeStyles, tokens } from '@fluentui/react-components'

const useStyles = makeStyles({
  root: {
    flexShrink: 0,
    width: '96px',
    height: '64px',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorBrandBackground2,
    color: tokens.colorBrandForeground1,
  },
})

function Thumb({ children }: { children: ReactNode }) {
  return (
    <svg className={useStyles().root} viewBox="0 0 96 64" fill="currentColor" aria-hidden="true">
      {children}
    </svg>
  )
}

const letter = { textAnchor: 'middle', fontWeight: 600, fontFamily: 'inherit' } as const

export const LearnThumb = () => (
  <Thumb>
    <text x="48" y="37" fontSize="26" {...letter}>
      A
    </text>
    <rect x="35" y="46" width="6" height="6" rx="3" />
    <rect x="45" y="46" width="18" height="6" rx="3" />
  </Thumb>
)

export const FallingThumb = () => (
  <Thumb>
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
  <Thumb>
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
  <Thumb>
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
  <Thumb>
    <path d="M12 52h72" stroke="currentColor" strokeWidth="2" />
    <rect x="42" y="36" width="8" height="15" opacity="0.6" />
    <path d="M20 26L78 36" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    <rect x="13" y="16" width="18" height="7" rx="3.5" />
    <rect x="20" y="42" width="5" height="9" opacity="0.6" />
  </Thumb>
)

export const ProsignsThumb = () => (
  <Thumb>
    <rect x="30" y="12" width="36" height="2.5" />
    <text x="48" y="38" fontSize="24" {...letter}>
      SK
    </text>
    <circle cx="25" cy="50" r="2.5" />
    <circle cx="33" cy="50" r="2.5" />
    <circle cx="41" cy="50" r="2.5" />
    <rect x="46" y="47.5" width="12" height="5" rx="2.5" />
    <circle cx="63" cy="50" r="2.5" />
    <rect x="68" y="47.5" width="12" height="5" rx="2.5" />
  </Thumb>
)

export const SpeedThumb = () => (
  <Thumb>
    <g fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
      <path d="M26 46a22 22 0 0 1 44 0" opacity="0.4" />
      <path d="M48 46 60 30" />
    </g>
    <circle cx="48" cy="46" r="4" />
  </Thumb>
)

export const DecoderThumb = () => (
  <Thumb>
    <rect x="25" y="14" width="12" height="22" rx="6" />
    <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M20 30a11 11 0 0 0 22 0M31 41v8M25 49h12" />
    </g>
    <text x="65" y="40" fontSize="24" {...letter}>
      A
    </text>
  </Thumb>
)
