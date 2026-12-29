import { Button, Text, makeStyles, tokens } from '@fluentui/react-components'
import { Dismiss20Regular } from '@fluentui/react-icons'
import { dismissInstall, promptInstall, useDevice } from '../lib/device'

const useStyles = makeStyles({
  root: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    minHeight: '48px',
    boxSizing: 'border-box',
    padding: '6px 24px',
    backgroundColor: tokens.colorBrandBackground2,
    '@media (max-width: 599px)': { padding: '6px 8px 6px 16px' },
  },
  text: { marginRight: 'auto' },
})

/** Offers to install the app, where the browser can, until it is dismissed. */
export function InstallBanner() {
  const s = useStyles()
  const { install, showInstall } = useDevice()
  if (!showInstall) return null
  return (
    <aside className={s.root} aria-label="Install">
      <Text className={s.text}>
        <Text weight="semibold">Install this app locally</Text>
        {install === 'ios' && (
          <>
            <br />
            Tap Share, then Add to Home Screen.
          </>
        )}
      </Text>
      {install === 'prompt' && <Button onClick={() => void promptInstall()}>Install</Button>}
      <Button
        appearance="transparent"
        icon={<Dismiss20Regular />}
        aria-label="Dismiss"
        title="Dismiss"
        onClick={dismissInstall}
      />
    </aside>
  )
}
