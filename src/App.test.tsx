import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('rendert die Startseite', async () => {
    window.location.hash = '#/'
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Start (folgt)' })).toBeInTheDocument()
  })
})
