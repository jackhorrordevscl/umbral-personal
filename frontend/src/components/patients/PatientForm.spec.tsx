import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PatientForm, { type PatientFormValues } from './PatientForm'
import type { ConsentStatus } from '../../types/patient'

function buildForm(overrides: Partial<PatientFormValues> = {}): PatientFormValues {
  return {
    fullName: '',
    rut: '',
    birthDate: '',
    occupation: '',
    phone: '',
    email: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    treatingPsychiatrist: '',
    treatingDoctor: '',
    defaultSessionAmount: '',
    ...overrides,
  }
}

function buildConsents(overrides: Partial<ConsentStatus> = {}): ConsentStatus {
  return { TREATMENT: false, TELEMEDICINE: false, ...overrides }
}

function renderForm(overrides: Partial<React.ComponentProps<typeof PatientForm>> = {}) {
  const props = {
    form: buildForm(),
    onChange: vi.fn(),
    consents: buildConsents(),
    onConsentsChange: vi.fn(),
    rutError: '',
    onRutChange: vi.fn(),
    formError: '',
    isPending: false,
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    stagedDocuments: [],
    onStagedDocumentsChange: vi.fn(),
    ...overrides,
  }
  render(<PatientForm {...props} />)
  return props
}

describe('PatientForm', () => {
  it('escribir el nombre completo llama a onChange con el form actualizado', async () => {
    const user = userEvent.setup()
    const props = renderForm()

    await user.type(screen.getByLabelText(/nombre completo/i), 'A')

    expect(props.onChange).toHaveBeenCalledWith(
      expect.objectContaining({ fullName: 'A' }),
    )
  })

  it('escribir el RUT llama a onRutChange, no a onChange', async () => {
    const user = userEvent.setup()
    const props = renderForm()

    await user.type(screen.getByLabelText(/^rut/i), '1')

    expect(props.onRutChange).toHaveBeenCalledWith('1')
    expect(props.onChange).not.toHaveBeenCalled()
  })

  it('muestra el error de RUT cuando rutError viene seteado', () => {
    renderForm({ rutError: 'RUT inválido' })

    expect(screen.getByText('RUT inválido')).toBeInTheDocument()
  })

  it('tildar un checkbox de consentimiento llama a onConsentsChange', async () => {
    const user = userEvent.setup()
    const props = renderForm()

    await user.click(screen.getByLabelText(/presencial/i))

    expect(props.onConsentsChange).toHaveBeenCalledWith(
      expect.objectContaining({ TREATMENT: true }),
    )
  })

  it('enviar el formulario llama a onSubmit', async () => {
    const user = userEvent.setup()
    const props = renderForm()

    await user.click(screen.getByRole('button', { name: /guardar ficha/i }))

    expect(props.onSubmit).toHaveBeenCalledTimes(1)
  })

  it('cancelar llama a onCancel', async () => {
    const user = userEvent.setup()
    const props = renderForm()

    await user.click(screen.getByRole('button', { name: /cancelar/i }))

    expect(props.onCancel).toHaveBeenCalledTimes(1)
  })

  it('muestra el error general del formulario cuando formError viene seteado', () => {
    renderForm({ formError: 'Ya existe un paciente con ese RUT' })

    expect(
      screen.getByText('Ya existe un paciente con ese RUT'),
    ).toBeInTheDocument()
  })

  it('deshabilita el botón de guardar mientras isPending es true', () => {
    renderForm({ isPending: true })

    expect(screen.getByRole('button', { name: /guardando/i })).toBeDisabled()
  })

  it('avisa que el representante se agrega después cuando la fecha de nacimiento es de un NNA', () => {
    const year = new Date().getFullYear() - 10
    renderForm({ form: buildForm({ birthDate: `${year}-01-01` }) })

    expect(screen.getByRole('note')).toHaveTextContent(/representante legal se agrega desde su ficha/i)
  })

  it('no muestra el aviso de NNA para un adulto', () => {
    renderForm({ form: buildForm({ birthDate: '1990-01-01' }) })

    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})

describe('PatientForm: consentimiento informado', () => {
  it('agrupa las casillas bajo el título "Consentimiento informado" y aclara que marcan una firma', () => {
    renderForm()

    const group = screen.getByRole('group', { name: 'Consentimiento informado' })
    expect(group).toContainElement(
      screen.getByLabelText('Firmó consentimiento para atención presencial'),
    )
    expect(group).toContainElement(screen.getByLabelText('Firmó consentimiento para telemedicina'))
    expect(group).toHaveTextContent(/No indica la modalidad de atención/)
  })

  it('avisa cuando un consentimiento está marcado sin el documento firmado adjunto', () => {
    renderForm({ consents: buildConsents({ TREATMENT: true }) })

    expect(screen.getByRole('note')).toHaveTextContent(
      /consentimiento para atención presencial pero no adjuntaste el documento firmado/,
    )
  })

  it('no avisa cuando el consentimiento marcado tiene su documento adjunto', () => {
    renderForm({
      consents: buildConsents({ TREATMENT: true }),
      stagedDocuments: [
        { file: new File(['x'], 'consentimiento.pdf'), type: 'INFORMED_CONSENT' },
      ],
    })

    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('muestra la ayuda del consentimiento al tocar el ícono "?"', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('button', { name: 'Ayuda: Consentimiento informado' }))

    expect(screen.getByRole('tooltip')).toHaveTextContent(/no definen la modalidad de las sesiones/)
  })
})
