import { useEffect } from 'react'
import { useLocation } from 'react-router'

const APP_NAME = 'Agenda Umbral'

// Keyed by the first path segment. Titles never carry patient data: they end up
// in the browser history of a possibly shared computer.
const SECTION_TITLES: Record<string, string> = {
  dashboard: 'Dashboard',
  patients: 'Pacientes',
  consultations: 'Consultas',
  calendar: 'Calendario',
  archivos: 'Repositorio',
  payments: 'Pagos',
  profile: 'Perfil',
  security: 'Seguridad',
  settings: 'Seguridad',
  suscripcion: 'Suscripción',
  login: 'Iniciar sesión',
  signup: 'Crear cuenta',
  'verify-email': 'Verificar email',
  'confirm-email-change': 'Cambio de email',
  'forgot-password': 'Recuperar contraseña',
  'reset-password': 'Restablecer contraseña',
  mfa: 'Recuperar acceso',
  'pago-recibido': 'Pago recibido',
  book: 'Agenda tu sesión',
}

export default function PageTitle() {
  const { pathname } = useLocation()

  useEffect(() => {
    const segment = pathname.split('/')[1]
    const section = segment ? SECTION_TITLES[segment] ?? 'Página no encontrada' : null
    document.title = section ? `${section} · ${APP_NAME}` : APP_NAME
  }, [pathname])

  return null
}
