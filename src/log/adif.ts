import { bandFor, type Activation, type Contact, type Programme } from './contact'

/** Modes that ADIF files under another, as [mode, submode]. */
const SUBMODES: Record<string, [string, string]> = {
  FT4: ['MFSK', 'FT4'],
  JS8: ['MFSK', 'JS8'],
  PSK31: ['PSK', 'PSK31'],
}

/** ADIF counts characters, of which only the plain ones are allowed. */
const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^ -~]/g, '')
    .trim()

const field = (name: string, value: string) => {
  const clean = plain(value)
  return clean && `<${name}:${clean.length}>${clean}`
}

/** `reference` is the park or summit the user was at. */
function record(c: Contact, programme?: Programme, reference?: string): string {
  const [date, time] = new Date(c.time).toISOString().split('T')
  const [mode, submode] = SUBMODES[c.mode] ?? [c.mode === 'Other' ? '' : c.mode, '']
  // Two kinds of place look different enough to tell apart.
  const theirs = /^[A-Z0-9]+-\d{4,5}$/.test(c.reference) ? 'POTA' : /\/.+-\d{3}$/.test(c.reference) ? 'SOTA' : ''
  const mine = programme?.toUpperCase()
  const place = reference ?? ''
  return [
    field('CALL', c.call),
    field('QSO_DATE', date.replaceAll('-', '')),
    field('TIME_ON', time.slice(0, 8).replaceAll(':', '')),
    field('BAND', c.band.replace(' ', '')),
    field('FREQ', c.khz ? String(Math.round(c.khz * 1000) / 1e6) : ''),
    field('MODE', mode),
    field('SUBMODE', submode),
    field('RST_SENT', c.sent),
    field('RST_RCVD', c.received),
    field('NAME', c.name),
    field('QTH', c.place),
    field('STATION_CALLSIGN', c.station),
    ...(mine && place ? [field('MY_SIG', mine), field('MY_SIG_INFO', place), field(`MY_${mine}_REF`, place)] : []),
    ...(theirs ? [field('SIG', theirs), field('SIG_INFO', c.reference), field(`${theirs}_REF`, c.reference)] : []),
    field('COMMENT', c.notes),
    '<EOR>',
  ]
    .filter(Boolean)
    .join(' ')
}

const header = (now: number) =>
  [
    'Fieldcopy log',
    field('ADIF_VER', '3.1.4'),
    field('CREATED_TIMESTAMP', new Date(now).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', ' ')),
    field('PROGRAMID', 'Fieldcopy'),
    '<EOH>',
  ].join('\n')

const file = (records: string[], now: number) => `${header(now)}\n\n${records.join('\n')}\n`
const byTime = (a: Contact, b: Contact) => a.time - b.time

export const toAdif = (contacts: Contact[], activations: Activation[], now = Date.now()) =>
  file(
    contacts.toSorted(byTime).map((c) => {
      const from = activations.find((a) => a.id === c.activation)
      return record(c, from?.programme, from?.references.join(','))
    }),
    now,
  )

export const activationToAdif = (activation: Activation, reference: string, contacts: Contact[], now = Date.now()) =>
  file(
    contacts
      .filter((c) => c.activation === activation.id)
      .toSorted(byTime)
      .map((c) => record(c, activation.programme, reference)),
    now,
  )

/** Named as POTA asks for: callsign, park and date. */
export const fileName = (activation: Activation, reference: string) =>
  `${activation.station}@${reference}-${new Date(activation.from).toISOString().slice(0, 10).replaceAll('-', '')}.adi`.replaceAll(
    '/',
    '-',
  )

function* recordsOf(source: string): Generator<Record<string, string>> {
  const tag = /<([a-z0-9_]+)(?::(\d+)(?::[^>]*)?)?>/gi
  const start = /<eoh>/i.exec(source)
  tag.lastIndex = start ? start.index + start[0].length : 0
  let fields: Record<string, string> = {}
  for (let m = tag.exec(source); m; m = tag.exec(source)) {
    const name = m[1].toUpperCase()
    if (name === 'EOR') {
      yield fields
      fields = {}
    } else if (m[2]) {
      const end = tag.lastIndex + Number(m[2])
      fields[name] = source.slice(tag.lastIndex, end).trim()
      tag.lastIndex = end
    }
  }
}

function timeOf(date = '', time = ''): number {
  const d = /^(\d{4})(\d\d)(\d\d)$/.exec(date)
  const t = /^(\d\d)(\d\d)(\d\d)?$/.exec(time || '0000')
  return d && t ? Date.parse(`${d[1]}-${d[2]}-${d[3]}T${t[1]}:${t[2]}:${t[3] ?? '00'}Z`) : NaN
}

const modeFrom = (mode = '', submode = '') => {
  const m = (submode || mode).toUpperCase()
  return m === 'USB' || m === 'LSB' ? 'SSB' : m
}

/** Reads the contacts in a file. Those without a callsign or a time are counted as left out. */
export function fromAdif(source: string, id: () => string) {
  const contacts: Contact[] = []
  const activations = new Map<string, Activation>()
  let skipped = 0
  for (const f of recordsOf(source)) {
    const time = timeOf(f.QSO_DATE, f.TIME_ON)
    const call = f.CALL?.toUpperCase()
    if (!call || !Number.isFinite(time)) {
      skipped++
      continue
    }
    const khz = Number(f.FREQ) > 0 ? Math.round(Number(f.FREQ) * 1e6) / 1000 : null
    const station = (f.STATION_CALLSIGN ?? f.OPERATOR ?? '').toUpperCase()
    const contact: Contact = {
      id: id(),
      time,
      call: call.slice(0, 20),
      khz,
      band: f.BAND ? f.BAND.toLowerCase().replace(/^([\d.]+)\s*(m|cm|mm)$/, '$1 $2') : khz ? bandFor(khz) : '',
      mode: modeFrom(f.MODE, f.SUBMODE),
      sent: f.RST_SENT ?? '',
      received: f.RST_RCVD ?? '',
      name: f.NAME ?? '',
      place: f.QTH ?? '',
      reference: (f.POTA_REF ?? f.SOTA_REF ?? f.SIG_INFO ?? '').toUpperCase(),
      notes: f.COMMENT ?? f.NOTES ?? '',
      station,
    }
    const sota = !!f.MY_SOTA_REF || f.MY_SIG?.toUpperCase() === 'SOTA'
    const pota = !!f.MY_POTA_REF || f.MY_SIG?.toUpperCase() === 'POTA'
    const mine = (f.MY_SOTA_REF ?? f.MY_POTA_REF ?? f.MY_SIG_INFO ?? '').toUpperCase()
    if (mine && (sota || pota)) {
      // One for each place and day.
      const key = `${station} ${mine} ${f.QSO_DATE}`
      const known = activations.get(key)
      const activation: Activation = known ?? {
        id: id(),
        programme: sota ? 'sota' : 'pota',
        references: mine.split(/[\s,]+/).filter(Boolean),
        station,
        from: time,
        to: time,
      }
      activation.from = Math.min(activation.from, time)
      activation.to = Math.max(activation.to ?? time, time)
      activations.set(key, activation)
      contact.activation = activation.id
    }
    contacts.push(contact)
  }
  return { contacts, activations: [...activations.values()], skipped }
}
