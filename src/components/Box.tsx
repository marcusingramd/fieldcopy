import type { ReactNode } from 'react'
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components'

const useStyles = makeStyles({
  boxes: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' },
  box: { borderRadius: tokens.borderRadiusLarge, backgroundColor: tokens.colorNeutralBackground3 },
  panel: { margin: '0 12px 12px' },
})

/** Holds boxes that open and close. */
export function Boxes({ open, children }: { open?: string[]; children: ReactNode }) {
  return (
    <Accordion multiple collapsible defaultOpenItems={open} className={useStyles().boxes}>
      {children}
    </Accordion>
  )
}

export function Box({ title, children }: { title: string; children: ReactNode }) {
  const s = useStyles()
  return (
    <AccordionItem value={title} className={s.box}>
      <AccordionHeader as="h2" expandIconPosition="end">
        <Text weight="semibold">{title}</Text>
      </AccordionHeader>
      <AccordionPanel className={s.panel}>{children}</AccordionPanel>
    </AccordionItem>
  )
}
