import { Component, type ReactNode } from 'react'
import { Button, Text } from '@fluentui/react-components'
import { reloadNewest } from '../lib/update'

/** Keeps the rest of the app working when a page fails. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" style={{ display: 'grid', gap: 16, justifyItems: 'start' }}>
        <Text>Something went wrong on this page.</Text>
        <Button onClick={() => void reloadNewest()}>Reload</Button>
      </div>
    )
  }
}
