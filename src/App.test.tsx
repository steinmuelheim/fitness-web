import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('rendert die Überschrift "Fitness"', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Fitness' })).toBeInTheDocument()
  })
})
