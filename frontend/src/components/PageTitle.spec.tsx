import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import PageTitle from './PageTitle'

function titleFor(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <PageTitle />
    </MemoryRouter>,
  )
  return document.title
}

describe('PageTitle', () => {
  it.each([
    ['/patients', 'Pacientes · Agenda Umbral'],
    ['/archivos', 'Repositorio · Agenda Umbral'],
    ['/suscripcion/retorno', 'Suscripción · Agenda Umbral'],
    ['/login', 'Iniciar sesión · Agenda Umbral'],
    ['/book/abc', 'Agenda tu sesión · Agenda Umbral'],
    ['/does-not-exist', 'Página no encontrada · Agenda Umbral'],
  ])('sets the tab title for %s', (path, expected) => {
    expect(titleFor(path)).toBe(expected)
  })
})
