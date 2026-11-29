import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import HelpTip from './HelpTip'
import FormField from './FormField'

describe('HelpTip', () => {
  it('starts closed and opens the help on click', async () => {
    const user = userEvent.setup()
    render(<HelpTip label="Horario">Explains the schedule.</HelpTip>)

    const button = screen.getByRole('button', { name: 'Ayuda: Horario' })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.click(button)

    expect(screen.getByRole('tooltip')).toHaveTextContent('Explains the schedule.')
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(button).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id)
  })

  it('a second click closes it', async () => {
    const user = userEvent.setup()
    render(<HelpTip label="Horario">Text</HelpTip>)
    const button = screen.getByRole('button', { name: 'Ayuda: Horario' })

    await user.click(button)
    await user.click(button)

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('opens on keyboard focus and closes on Escape without bubbling the key', async () => {
    const user = userEvent.setup()
    const onParentKeyDown = vi.fn()
    render(
      <div onKeyDown={onParentKeyDown}>
        <HelpTip label="Horario">Text</HelpTip>
      </div>,
    )

    await user.tab()
    expect(screen.getByRole('tooltip')).toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(onParentKeyDown).not.toHaveBeenCalled()
  })

  it('closes when clicking outside', async () => {
    const user = userEvent.setup()
    render(
      <>
        <HelpTip label="Horario">Text</HelpTip>
        <p>outside</p>
      </>,
    )
    await user.click(screen.getByRole('button', { name: 'Ayuda: Horario' }))

    fireEvent.pointerDown(screen.getByText('outside'))

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('does not submit the surrounding form', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <HelpTip label="Horario">Text</HelpTip>
      </form>,
    )

    await user.click(screen.getByRole('button', { name: 'Ayuda: Horario' }))

    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('FormField help', () => {
  it('shows the help icon next to the label and keeps the label linked to the control', async () => {
    const user = userEvent.setup()
    render(
      <FormField id="amount" label="Monto" help="Amount charged per session.">
        <input id="amount" />
      </FormField>,
    )

    expect(screen.getByLabelText('Monto')).toHaveAttribute('id', 'amount')
    await user.click(screen.getByRole('button', { name: 'Ayuda: Monto' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('Amount charged per session.')
  })

  it('renders no help icon when help is not given', () => {
    render(
      <FormField id="amount" label="Monto">
        <input id="amount" />
      </FormField>,
    )

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
