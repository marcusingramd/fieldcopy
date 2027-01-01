import { useEffect, useState, type ReactNode } from 'react'
import { DELETED, deleteEverything } from '../lib/forget'
import { Button, COMPACT, Confirm, Link, Message, Text, color, makeStyles, shape } from '../ui'

/** The latest release of the apps, for which tools/app/notes.md has the same list. */
const RELEASE = '0.5.0'
const APPS = [
  { name: 'Windows', needs: 'Windows 10 or 11, Intel or AMD', file: 'windows_x64.exe', size: 110 },
  {
    name: 'Windows on ARM',
    needs: 'Windows 11, such as Snapdragon',
    file: 'windows_arm64.exe',
    size: 104,
  },
  { name: 'Android', needs: 'Android 8 or later, 64-bit', file: 'android.apk', size: 56 },
  { name: 'Raspberry Pi', needs: 'Pi 4 or 5, 64-bit', file: 'arm64.deb', size: 29 },
]
const GITHUB = 'https://github.com/marcusingramd/fieldcopy'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  section: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '20px',
    padding: '24px',
    borderRadius: shape.extraLarge,
    backgroundColor: color.surfaceContainer,
    [COMPACT]: { padding: '20px 16px' },
  },
  part: {
    display: 'grid',
    gap: '4px',
    '& p': { margin: 0, textAlign: 'justify', hyphens: 'none', [COMPACT]: { textAlign: 'left' } },
  },
  heading: { margin: 0 },
  apps: { display: 'grid', gap: '4px', listStyleType: 'none', margin: 0, padding: 0 },
  app: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
    padding: '12px 16px',
    borderRadius: shape.extraSmall,
    backgroundColor: color.surfaceContainerHighest,
    ':first-child': { borderTopLeftRadius: shape.large, borderTopRightRadius: shape.large },
    ':last-child': { borderBottomLeftRadius: shape.large, borderBottomRightRadius: shape.large },
  },
  name: { display: 'grid', minWidth: 0 },
  needs: { color: color.onSurfaceVariant },
})

function Part({ title, children }: { title?: string; children: ReactNode }) {
  const s = useStyles()
  return (
    <div className={s.part}>
      {title && (
        <Text as="h3" type="title-medium" className={s.heading}>
          {title}
        </Text>
      )}
      <Text as="p" type="body-large">
        {children}
      </Text>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const s = useStyles()
  return (
    <section className={s.section}>
      <Text as="h2" type="title-large" className={s.heading}>
        {title}
      </Text>
      {children}
    </section>
  )
}

function Downloads() {
  const s = useStyles()
  return (
    <ul className={s.apps}>
      {APPS.map((x) => (
        <li key={x.name} className={s.app}>
          <div className={s.name}>
            <Text type="title-medium">{x.name}</Text>
            <Text className={s.needs}>
              {x.needs}, {x.size} MB
            </Text>
          </div>
          <Button
            icon="download"
            href={`${GITHUB}/releases/download/app-v${RELEASE}/Fieldcopy_${RELEASE}_${x.file}`}
            label={`Download for ${x.name}`}
          >
            Download
          </Button>
        </li>
      ))}
    </ul>
  )
}

function DeleteEverything() {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [done] = useState(() => history.state === DELETED)
  useEffect(() => {
    if (done) history.replaceState(null, '')
  }, [done])
  return (
    <>
      <div>
        <Button icon="delete" variant="error" idle={busy} onClick={() => setAsking(true)}>
          Delete everything
        </Button>
      </div>
      {done && !failed && <Message tone="success">Everything was deleted.</Message>}
      {failed && (
        <Message tone="error">
          Some data couldn't be deleted. Clear the data for this site in your browser's settings instead.
        </Message>
      )}
      <Confirm
        open={asking}
        title="Delete everything?"
        action="Delete everything"
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setBusy(true)
          setFailed(false)
          deleteEverything().catch(() => {
            setBusy(false)
            setFailed(true)
          })
        }}
      >
        This deletes your log, progress, scores, settings, station, decoded text and recordings from this browser. You
        can't undo this. To keep a copy, first export a backup in Settings.
      </Confirm>
    </>
  )
}

export function About() {
  const s = useStyles()
  return (
    <div className={s.root}>
      <Section title="About Fieldcopy">
        <Part>
          Fieldcopy decodes, sends and teaches Morse code, and shows what is on the air. It is free and has no account
          and no ads. It runs in your browser, and you can install it as an app from{' '}
          <Link href="#options">Settings</Link>.
        </Part>
      </Section>

      <Section title="Download the app">
        <Part>
          Version {RELEASE} is an early version. The Android and Windows apps have all of Fieldcopy. The Raspberry Pi
          app has the decoder and the logbook so far. To move your log and progress, export a backup in{' '}
          <Link href="#options">Settings</Link> here and import it in the app.
        </Part>
        <Downloads />
        <Part title="Windows">
          The installer isn't signed yet, so Windows shows "Windows protected your PC". Choose More info, then Run
          anyway.
        </Part>
        <Part title="Android">
          Open the file on your phone. The first time, Android asks you to allow your browser to install apps. Allow it,
          then go back and choose Install.
        </Part>
        <Part title="Raspberry Pi">
          Run <code>sudo apt install ./Fieldcopy_{RELEASE}_arm64.deb</code> in the folder with the file.
        </Part>
        <Part>
          <Link href={`${GITHUB}/releases/tag/app-v${RELEASE}`} external>
            What's new and all files
          </Link>
        </Part>
      </Section>

      <Section title="How it works">
        <Part title="Decoder">
          The <Link href="#decoder">decoder</Link> listens to your microphone or, on a computer, to another browser tab.
          It finds the pitch of the signal, and a small neural network turns the tone into letters. The network is
          downloaded the first time you use a mode, and then runs on your device. Letters it is less sure of are
          highlighted.
        </Part>
        <Part title="Conversation mode">
          A second small network works out where one station stops and another starts, and picks out callsigns, names,
          places and reports. It can be wrong, so check anything important against the text and the recording.
        </Part>
        <Part title="Keyer">
          The <Link href="#keyer">keyer</Link> plays what you type as Morse, or reads what you send with a straight key
          or paddles, and measures your timing.
        </Part>
        <Part title="Shack">
          <Link href="#shack">Shack</Link> lists stations that others have just reported, and shows them on a map with
          day and night. The position of the sun, distances and bearings are worked out on your device.
        </Part>
        <Part title="Band forecast">
          This is the International Telecommunication Union's P.533 method, run on your device. It uses the month, the
          expected number of sunspots, your power, antenna and mode to estimate on how many days of the month a signal
          should get through. It doesn't know about today's conditions.
        </Part>
        <Part title="Logbook">
          The <Link href="#logbook">logbook</Link> keeps your contacts, with a count for parks and summits. It works
          without a connection, and saves the log as an ADIF file, which other logs and award sites can read.
        </Part>
        <Part title="Learn and Practice">
          <Link href="#learn">Learn</Link> adds a few characters at a time and moves on as you get them right.{' '}
          <Link href="#practice">Practice</Link> uses the characters you have met, and scores more for harder ones.
        </Part>
      </Section>

      <Section title="Privacy">
        <Part>
          Fieldcopy has no server of its own that collects anything. There is no tracking, no analytics and no cookies.
        </Part>
        <Part title="What is kept on your device">
          Your callsign, progress, scores, settings, station and log are saved in this browser. So are the last decoded
          text, your recordings with their text and corrections, and the latest spots and space weather. None of it is
          sent to us.
        </Part>
        <Part title="Microphone and tab sound">
          Your browser asks before the decoder can listen. The sound is decoded on your device and is never uploaded. It
          is only saved if you start a recording.
        </Part>
        <Part title="Recordings">
          Recordings stay on your device until you delete them, and only leave it if you save or share the file. They
          can hold other people's callsigns, names and voices, so think of them before you share one.
        </Part>
        <Part title="Logbook">
          Your log is never uploaded. It leaves your device only if you export it or a backup and share the file. It
          holds other people's callsigns, names and places.
        </Part>
        <Part title="Location">
          Shack only asks for your location if you press Use my location. It keeps a locator, which is a square of a few
          kilometers, and not your exact position. You can type a town, coordinates, a locator or a callsign instead,
          which is looked up on your device. Your browser may use its own service to find where you are.
        </Part>
        <Part title="Other sites">
          While Shack is open, it gets spots from HamQTH, Parks on the Air or Summits on the Air, whichever you choose,
          and space weather from NOAA. Like any site you visit, they can see your IP address and browser. HamQTH also
          gets the band you choose. Your station, location and callsign are not sent. The rest of the app doesn't
          contact other sites.
        </Part>
        <Part title="Downloaded apps">
          The apps for Android and Windows keep everything on your device too. They ask GitHub once a day if there is a
          newer version, so GitHub can see your IP address. Nothing about you is sent. The Windows app can download a
          language model from Microsoft. It runs on your computer and your text is not sent anywhere, but it connects to
          Microsoft for a list of models, and may report that it is running.
        </Part>
        <Part title="Hosting">
          The app is hosted on GitHub Pages. GitHub can log the IP addresses of visitors for security, as its{' '}
          <Link
            href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
            external
          >
            privacy statement
          </Link>{' '}
          explains.
        </Part>
        <Part title="Deleting your data">
          Reset progress in <Link href="#options">Settings</Link> deletes only your levels and scores. Delete everything
          also deletes your log, settings, station, decoded text, recordings and downloaded decoder files. As nothing is
          kept elsewhere, it can't be brought back.
        </Part>
        <DeleteEverything />
      </Section>

      <Section title="Credits">
        <Part>
          The decoder is based on{' '}
          <Link href="https://github.com/e04/web-deep-cw-decoder" external>
            DeepCW
          </Link>
          , and the forecast on software from{' '}
          <Link href="https://github.com/ITU-R-Study-Group-3/ITU-R-HF" external>
            ITU-R Study Group 3
          </Link>
          . The map is from Natural Earth, the towns are from GeoNames, and the list of countries is by Jim Reisert,
          AD1C. See the{' '}
          <Link href="./licenses.txt" external>
            licenses
          </Link>
          . The code is on{' '}
          <Link href={GITHUB} external>
            GitHub
          </Link>
          .
        </Part>
      </Section>
    </div>
  )
}
