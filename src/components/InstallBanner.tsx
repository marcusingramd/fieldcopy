import { Button, IconButton, Text, color, makeStyles } from '../ui'
import { dismissInstall, promptInstall, useDevice } from '../lib/device'

const useStyles = makeStyles({
  root: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    minHeight: '56px',
    boxSizing: 'border-box',
    padding: '6px 24px',
    backgroundColor: color.tertiaryContainer,
    color: color.onTertiaryContainer,
    '@media (max-width: 599px)': { padding: '6px 8px 6px 16px' },
  },
  text: { marginRight: 'auto' },
})

/** Offers the app, from the browser or as a download, until it is dismissed. */
export function InstallBanner() {
  const s = useStyles()
  const { install, hasDownload, showInstall } = useDevice()
  if (!showInstall) return null
  return (
    <aside className={s.root} aria-label="Install">
      <Text className={s.text}>
        <Text type="title-small">Get the app</Text>
        {install === 'ios' && (
          <>
            <br />
            Tap Share, then Add to Home Screen.
          </>
        )}
      </Text>
      {install === 'prompt' && (
        <Button variant={hasDownload ? 'tonal' : 'filled'} onClick={() => void promptInstall()}>
          Install
        </Button>
      )}
      {hasDownload && (
        <Button variant="filled" href="#about">
          Downloads
        </Button>
      )}
      <IconButton icon="close" label="Dismiss" onClick={dismissInstall} />
    </aside>
  )
}
