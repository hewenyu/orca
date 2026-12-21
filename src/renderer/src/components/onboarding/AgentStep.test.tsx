// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentStep } from './AgentStep'

afterEach(() => {
  cleanup()
})

describe('AgentStep', () => {
  it('renders only supported personal agents and omits pruned agents even if detected', () => {
    render(
      <AgentStep
        agentSurface="terminal"
        selectedAgent="claude"
        onSelect={vi.fn()}
        detectedSet={new Set(['claude', 'codex', 'antigravity', 'gemini', 'aider', 'goose'])}
        isDetecting={false}
      />
    )

    expect(screen.getByRole('button', { name: /Claude/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Codex/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Antigravity/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Gemini/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Aider/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Goose/i })).toBeNull()
  })

  it('orders chat-capable installed agents ahead of terminal-only agents in chat mode', () => {
    render(
      <AgentStep
        agentSurface="chat"
        selectedAgent="antigravity"
        onSelect={vi.fn()}
        detectedSet={new Set(['claude', 'antigravity'])}
        isDetecting={false}
        chatAgents={['claude', 'antigravity']}
        chatDetected={['antigravity']}
      />
    )

    const buttons = screen
      .getAllByRole('button')
      .map((btn) => btn.textContent ?? '')
      .filter((text) => text.includes('Claude') || text.includes('Antigravity'))
    expect(buttons[0]).toContain('Antigravity')
    expect(buttons[1]).toContain('Claude')
  })

  it('lists installed supported agents in Detected on your system and remaining supported agents in Not installed', () => {
    const onSelect = vi.fn()
    render(
      <AgentStep
        agentSurface="terminal"
        selectedAgent="claude"
        onSelect={onSelect}
        detectedSet={new Set(['claude'])}
        isDetecting={false}
      />
    )

    expect(screen.getByText('Detected on your system').parentElement?.textContent).toContain('1')
    fireEvent.click(screen.getByRole('button', { name: /Show 2 more agents/i }))
    expect(screen.getByText('Not installed')).toBeTruthy()
    const codexButton = screen.getByRole('button', { name: /Codex/i })
    fireEvent.click(codexButton)
    expect(onSelect).toHaveBeenCalledWith('codex', true)
  })

  it('labels uninstalled terminal-only supported agents as Opens in a terminal in chat mode', () => {
    render(
      <AgentStep
        agentSurface="chat"
        selectedAgent="claude"
        onSelect={vi.fn()}
        detectedSet={new Set(['claude'])}
        isDetecting={false}
        chatAgents={['claude']}
        chatDetected={['claude']}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Show 2 more agents/i }))
    expect(screen.getByText('Not installed')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Codex/i }).textContent).toContain(
      'Opens in a terminal'
    )
  })
})
