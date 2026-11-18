import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { requestPersistentStorage } from './persistentStorage'
import { StorageStatus } from './StorageStatus'

describe('StorageStatus', () => {
  it('storageStatus_rendersAllThreeStates_andHint', async () => {
    const cases = [
      ['granted', 'Persistenter Speicher: aktiv'],
      ['denied', 'Persistenter Speicher: nicht gewährt — exportiere regelmäßig'],
      ['unsupported', 'Persistenter Speicher: nicht unterstützt'],
    ] as const
    for (const [status, text] of cases) {
      const r = render(<StorageStatus getStatus={async () => status} />)
      expect(await screen.findByText(text)).toBeInTheDocument()
      expect(screen.getByTestId('storage_status')).toHaveTextContent(text)
      expect(screen.getByTestId('storage_hint')).toHaveTextContent(
        'Auf dem iPhone: App zum Home-Bildschirm hinzufügen, sonst kann Safari Daten nach einigen Wochen ohne Nutzung löschen. Exportiere deine Daten regelmäßig.')
      r.unmount()
    }
  })

  it('storageStatus_failingLookup_showsUnsupported', async () => {
    render(<StorageStatus getStatus={async () => { throw new Error('x') }} />)
    expect(await screen.findByText('Persistenter Speicher: nicht unterstützt')).toBeInTheDocument()
  })
})

describe('StorageStatus startup request', () => {
  it('storageStatus_updatesWhenStartupRequestResolves', async () => {
    let grant: ((v: boolean) => void) | undefined
    const fake = { persisted: async () => false, persist: () => new Promise<boolean>((r) => { grant = r }) }
    Object.defineProperty(navigator, 'storage', { value: fake, configurable: true })
    try {
      const startup = requestPersistentStorage() // the single call made at app start, still pending
      render(<StorageStatus />)
      expect(screen.getByTestId('storage_status')).toHaveTextContent('wird geprüft')
      await vi.waitFor(() => expect(grant).toBeDefined()) // persist() is reached after persisted() resolved
      await act(async () => { grant!(true); await startup })
      expect(await screen.findByText('Persistenter Speicher: aktiv')).toBeInTheDocument()
    } finally {
      delete (navigator as unknown as { storage?: unknown }).storage
    }
  })
})
