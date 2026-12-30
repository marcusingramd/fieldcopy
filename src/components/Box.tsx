import { useId, useState, type ReactNode } from 'react'
import { Icon } from '../ui'

/** Holds boxes that open and close. */
export function Boxes({ children }: { children: ReactNode }) {
  return <div className="list">{children}</div>
}

export function Box({
  title,
  open: initial = false,
  children,
}: {
  title: string
  open?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(initial)
  const id = useId()
  return (
    <section className="item">
      <h2 className="text">
        <button
          type="button"
          className="panel-head state"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {title}
          <span>
            <Icon name="keyboard_arrow_down" />
          </span>
        </button>
      </h2>
      <div id={id} className="panel-body" hidden={!open}>
        {open && children}
      </div>
    </section>
  )
}
