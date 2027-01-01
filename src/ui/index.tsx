import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentPropsWithoutRef,
  type ElementType,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { mergeClasses } from '@griffel/react'
import { Icon, type IconName } from './icons'

export { makeStyles, mergeClasses } from '@griffel/react'
export { Icon, type IconName } from './icons'
export { COMPACT, EXPANDED, color, disabled, mono, shape } from './tokens'

type Type =
  | 'display-large'
  | 'display-medium'
  | 'headline-large'
  | 'headline-medium'
  | 'headline-small'
  | 'title-large'
  | 'title-medium'
  | 'title-small'
  | 'body-large'
  | 'body-medium'
  | 'body-small'
  | 'label-large'
  | 'label-medium'

type TextProps<T extends ElementType> = { as?: T; type?: Type } & ComponentPropsWithoutRef<T>

export function Text<T extends ElementType = 'span'>({ as, type = 'body-medium', className, ...props }: TextProps<T>) {
  const Tag: ElementType = as ?? 'span'
  return <Tag className={mergeClasses('text', type, className)} {...props} />
}

const VARIANTS = {
  filled: 'filled',
  tonal: 'tonal',
  outlined: 'outlined',
  text: 'text-only',
  surface: 'surface',
  error: 'error',
}

type NativeButton = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & { ref?: Ref<HTMLButtonElement> }

interface ButtonProps extends NativeButton {
  variant?: keyof typeof VARIANTS
  /** For the main action of a screen. */
  medium?: boolean
  icon?: IconName
  /** Can't be used now, but keeps the focus if it has it. */
  idle?: boolean
  /** Sends the form it is in. */
  submit?: boolean
  /** Makes it a link. */
  href?: string
  download?: string
  /** What screen readers say of a link. */
  label?: string
}

export function Button({
  variant = 'tonal',
  medium,
  icon,
  idle,
  submit,
  href,
  download,
  label,
  className,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const classes = mergeClasses('button state', VARIANTS[variant], medium && 'medium', className)
  const content = (
    <>
      {icon && <Icon name={icon} size={medium ? 24 : 20} />}
      {children}
    </>
  )
  if (href !== undefined || download !== undefined)
    return (
      <a className={classes} href={href} download={download} aria-label={label}>
        {content}
      </a>
    )
  return (
    <button
      type={submit ? 'submit' : 'button'}
      className={classes}
      aria-disabled={idle || undefined}
      onClick={idle ? undefined : onClick}
      {...props}
    >
      {content}
    </button>
  )
}

interface IconButtonProps extends NativeButton {
  icon: IconName
  label: string
  /** Can't be used now, but keeps the focus if it has it. */
  idle?: boolean
}

export function IconButton({ icon, label, idle, className, onClick, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      className={mergeClasses('icon-button state', className)}
      aria-label={label}
      title={label}
      aria-disabled={idle || undefined}
      onClick={idle ? undefined : onClick}
      {...props}
    >
      <Icon name={icon} />
    </button>
  )
}

/** Moves the focus between buttons with the arrow keys. */
function moveFocus(e: KeyboardEvent<HTMLElement>, press: boolean) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
  if (!step) return
  e.preventDefault()
  e.stopPropagation()
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  const next = all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length]
  next.focus()
  if (press) next.click()
}

interface GroupProps<T extends string> {
  label: string
  options: { value: T; label: string; disabled?: boolean }[]
  value: T
  onChange: (value: T) => void
  /** Takes up the whole width. */
  fill?: boolean
  className?: string
}

/** Connected buttons, for choosing one of a few. */
export function ButtonGroup<T extends string>({ label, options, value, onChange, fill, className }: GroupProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={mergeClasses('group', fill && 'fill', className)}
      onKeyDown={(e) => moveFocus(e, true)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          disabled={o.disabled}
          className="state"
          onClick={() => o.value !== value && onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Links to the parts of a page. */
export function Tabs({ label, items }: { label: string; items: { href: string; name: string; current: boolean }[] }) {
  return (
    <nav className="tabs" aria-label={label}>
      {items.map((x) => (
        <a key={x.href} href={x.href} className="state" aria-current={x.current ? 'page' : undefined}>
          <span>{x.name}</span>
        </a>
      ))}
    </nav>
  )
}

interface SwitchProps {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  className?: string
}

export function Switch({ label, hint, checked, onChange, className }: SwitchProps) {
  return (
    <label className={mergeClasses('switch-row', className)}>
      <span>
        <Text type="body-large">{label}</Text>
        {hint && <div className="hint">{hint}</div>}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  )
}

interface RadioProps {
  name: string
  checked: boolean
  onChange: () => void
  className?: string
  children: ReactNode
}

export function Radio({ name, checked, onChange, className, children }: RadioProps) {
  return (
    <label className={mergeClasses('radio-row', className)}>
      <input type="radio" className="radio" name={name} checked={checked} onChange={onChange} />
      {children}
    </label>
  )
}

interface CheckboxProps {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
}

export function Checkbox({ label, hint, checked, onChange }: CheckboxProps) {
  return (
    <label className="check-row">
      <input type="checkbox" className="check" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <Text type="body-large">{label}</Text>
        {hint && <Text>{hint}</Text>}
      </span>
    </label>
  )
}

interface SliderProps {
  label: string
  /** The value in words. */
  text: string
  min: number
  max: number
  step: number
  value: number
  onChange: (value: number) => void
}

export function Slider({ label, text, min, max, step, value, onChange }: SliderProps) {
  const share = Math.min(1, Math.max(0, (value - min) / (max - min)))
  return (
    <div className="slider" style={{ ['--share' as string]: share }}>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={text}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="active" />
      <span className="rest" />
      <span className="handle" />
    </div>
  )
}

interface SelectProps {
  label: string
  hint?: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}

export function Select({ label, hint, value, onChange, options }: SelectProps) {
  const id = useId()
  return (
    <div className="field">
      <div className="box">
        <label htmlFor={id}>{label}</label>
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="arrow_drop_down" />
      </div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

interface TextAreaProps {
  label: string
  value: string
  spellCheck?: boolean
  onChange: (value: string) => void
}

export function TextArea({ label, value, spellCheck, onChange }: TextAreaProps) {
  const id = useId()
  return (
    <div className="box">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} value={value} spellCheck={spellCheck} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

interface TextFieldProps {
  /** A callsign or another code unless it says otherwise. */
  kind?: 'code' | 'words' | 'number' | 'date' | 'time'
  placeholder?: string
  ref?: Ref<HTMLInputElement>
  label: string
  value: string
  hint?: string
  error?: boolean
  onChange: (value: string) => void
}

/** Nothing typed is corrected, as it may be a callsign or another code. */
export function TextField({ kind = 'code', placeholder, ref, label, value, hint, error, onChange }: TextFieldProps) {
  const id = useId()
  return (
    <div className="field">
      <div className="box">
        <label htmlFor={id}>{label}</label>
        <input
          ref={ref}
          id={id}
          type={kind === 'date' || kind === 'time' ? kind : 'text'}
          inputMode={kind === 'number' ? 'decimal' : undefined}
          placeholder={placeholder}
          value={value}
          autoCapitalize={kind === 'words' ? 'words' : 'characters'}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {hint && (
        <div id={`${id}-hint`} className="hint" role={error ? 'alert' : undefined}>
          {hint}
        </div>
      )}
    </div>
  )
}

interface ProgressProps {
  label: string
  /** 0–1, or nothing if it can't be told. */
  value?: number
  error?: boolean
}

export function Progress({ label, value, error }: ProgressProps) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === undefined ? undefined : Math.round(value * 100)}
      className={mergeClasses('progress', error && 'error', value === undefined && 'waiting')}
    >
      <span className="done" style={value === undefined ? undefined : { width: `${value * 100}%` }} />
      {(value === undefined || value < 1) && <span className="left" />}
    </div>
  )
}

interface MenuProps {
  label: string
  options: { value: string; content: ReactNode }[]
  value: string
  onChange: (value: string) => void
  className?: string
}

/** A button that opens a list to choose from. */
export function ChoiceMenu({ label, options, value, onChange, className }: MenuProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  return (
    <div
      ref={root}
      className={mergeClasses('menu-anchor', className)}
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <Button ref={button} variant="outlined" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <Icon name="arrow_drop_down" size={20} />
      </Button>
      {open && (
        <div
          role="menu"
          aria-label={label}
          className="menu"
          onKeyDown={(e) => {
            if (e.key === 'Escape') close()
            else moveFocus(e, false)
          }}
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="menuitemradio"
              aria-checked={o.value === value}
              className="state"
              onClick={() => {
                close()
                if (o.value !== value) onChange(o.value)
              }}
            >
              <span style={{ flex: 1 }}>{o.content}</span>
              {o.value === value && <Icon name="check" size={20} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface ConfirmProps {
  open: boolean
  title: string
  children: ReactNode
  action: string
  variant?: 'error' | 'filled'
  /** Whether the action can't be used now. */
  idle?: boolean
  onConfirm: () => void
  onClose: () => void
}

/** Asks before something that can't be undone, or needs a choice. */
export function Confirm({ open, title, children, action, variant = 'error', idle, onConfirm, onClose }: ConfirmProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    if (open) ref.current?.showModal()
    else ref.current?.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={id}
      onClose={onClose}
      onClick={(e) => {
        // Only its backdrop is outside its box.
        const box = e.currentTarget.getBoundingClientRect()
        const inside =
          e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom
        if (e.target === e.currentTarget && !inside) onClose()
      }}
    >
      <Text as="h2" type="headline-small" id={id}>
        {title}
      </Text>
      {children}
      <div>
        <Button variant="text" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant={variant}
          idle={idle}
          onClick={() => {
            onConfirm()
            onClose()
          }}
        >
          {action}
        </Button>
      </div>
    </dialog>
  )
}

const TONES = { info: 'info', success: 'check_circle', warning: 'warning', error: 'error' } as const

interface MessageProps {
  tone?: keyof typeof TONES
  className?: string
  children: ReactNode
  actions?: ReactNode
}

export function Message({ tone = 'info', className, children, actions }: MessageProps) {
  return (
    <div className={mergeClasses('notice', tone, className)} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={TONES[tone]} />
      <span>{children}</span>
      {actions}
    </div>
  )
}

export function Avatar({ text, person, size = 32 }: { text: string; person: number; size?: number }) {
  const n = person % 8
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        backgroundColor: `var(--person${n})`,
        color: `var(--onPerson${n})`,
      }}
    >
      {text}
    </span>
  )
}

type LinkProps = ComponentPropsWithoutRef<'a'> & { external?: boolean }

export function Link({ external, className, href, onClick, children, ...props }: LinkProps) {
  if (href === undefined)
    return (
      <button type="button" className="link" onClick={onClick as unknown as () => void}>
        {children}
      </button>
    )
  return (
    <a
      className={mergeClasses('link', className)}
      href={href}
      {...(external && { target: '_blank', rel: 'noreferrer' })}
      {...props}
    >
      {children}
    </a>
  )
}
