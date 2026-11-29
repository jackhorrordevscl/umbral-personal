import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatChileShortDateTime } from '../utils/datetime';
import { ShieldCheck, ShieldOff, QrCode, Calendar, UserPlus, Copy, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { getApiErrorMessage } from '../utils/api-error';
import { normalizeMfaCode } from '../utils/mfa-code';
import RecoveryCodesReveal from '../components/RecoveryCodesReveal';
import ErrorBanner from '../components/ui/ErrorBanner';
import { useProfile, type Profile } from '../hooks/useProfile';
import {
  useCalendarStatus,
  useConnectCalendar,
  useDisconnectCalendar,
} from '../hooks/useCalendarIntegration';
import { useCreateInvitation } from '../hooks/useInvitations';
import {
  useMfaHistory,
  useGenerateMfa,
  useEnableMfa,
  useDisableMfa,
} from '../hooks/useMfa';
import HelpTip from "../components/ui/HelpTip";
import { HELP } from "../utils/helpTexts";

// Compliance: TOTP no permite distinguir "dispositivos" reales (cualquier
// app que escanee el mismo secreto es indistinguible para el backend) --
// esto es el rótulo de CUÁNDO y desde dónde se tocó MFA, no un listado de
// dispositivos registrados. Ver ProfileService.getMfaHistory.
const MFA_HISTORY_LABELS: Record<string, string> = {
  MFA_ENABLED: 'MFA activado',
  MFA_DISABLED: 'MFA desactivado',
  MFA_DISABLED_VIA_RECOVERY: 'MFA desactivado con código de recuperación',
  MFA_RECOVERY_CODES_GENERATED: 'Códigos de recuperación generados',
};

// PR2a (session-calendar-view, design.md "Decision: SettingsPage split"):
// extraído de SettingsPage.tsx. MfaCard solo se monta cuando `profile` ya
// llegó (ver SecurityPage abajo) -- así `step` se inicializa una sola vez
// con datos reales via lazy initializer, sin useEffect+setState sincrónico
// (evita cascading renders, regla react-hooks/set-state-in-effect).
function MfaCard({
  profile,
  onMfaChanged,
}: {
  profile: Profile | undefined;
  onMfaChanged: () => void;
}) {
  const { user } = useAuth();

  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  // Issue #202: loading/error salen de las mutaciones (isPending/error). El
  // banner es único: muestra el error de la última acción, y cada acción
  // resetea las otras antes de empezar (equivale al setError('') original).
  const generateMutation = useGenerateMfa();
  const enableMutation = useEnableMfa();
  const disableMutation = useDisableMfa();
  const loading =
    generateMutation.isPending || enableMutation.isPending || disableMutation.isPending;
  const error = generateMutation.isError
    ? getApiErrorMessage(generateMutation.error, 'Error al generar el código QR')
    : enableMutation.isError
      ? getApiErrorMessage(enableMutation.error, 'Código inválido. Intenta de nuevo.')
      : disableMutation.isError
        ? getApiErrorMessage(disableMutation.error, 'Código inválido. Intenta de nuevo.')
        : '';
  // El enrolamiento obligatorio pasa en LoginPage (login() fuerza MFA antes
  // de entregar sesión), así que para cuando se llega acá casi siempre ya
  // está activo -- sin consultar el estado real, esta pantalla arrancaba
  // siempre en 'idle' y nunca mostraba la opción de desactivar. Si
  // `profile` llegó en error (isLoading ya en false, data undefined), se
  // arranca igual en 'idle' -- mismo comportamiento que el fetch original.
  const [step, setStep] = useState<'idle' | 'scan' | 'verify' | 'done'>(
    profile?.mfaEnabled ? 'done' : 'idle',
  );
  // Issue #50: mfa/enable entrega recoveryCodes en la misma respuesta, una
  // única vez -- se muestran antes del estado "MFA activo" normal, no junto
  // a él, para no perderlos entre el resto del contenido de esa pantalla.
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const resetErrors = () => {
    generateMutation.reset();
    enableMutation.reset();
    disableMutation.reset();
  };

  const handleGenerateQR = () => {
    resetErrors();
    generateMutation.mutate(undefined, {
      onSuccess: (data) => {
        setQrCode(data.qrCode);
        setSecret(data.secret);
        setStep('scan');
      },
    });
  };

  const handleEnableMfa = (e: React.FormEvent) => {
    e.preventDefault();
    resetErrors();
    enableMutation.mutate(token, {
      onSuccess: (data) => {
        setRecoveryCodes(data.recoveryCodes ?? null);
        setMessage('MFA activado correctamente. Tu cuenta ahora requiere doble factor.');
        setToken('');
        setStep('done');
        onMfaChanged();
      },
    });
  };

  const handleDisableMfa = (e: React.FormEvent) => {
    e.preventDefault();
    resetErrors();
    disableMutation.mutate(token, {
      onSuccess: () => {
        setMessage('MFA desactivado.');
        setStep('idle');
        setToken('');
        onMfaChanged();
      },
    });
  };

  return (
    <div className="card mb-6 break-inside-avoid">
      <div className="flex items-center gap-3 mb-6">
        <div className="bg-sage-50 p-3 rounded-lg">
          <ShieldCheck size={22} className="text-sage-600 dark:text-sage-400" />
        </div>
        <div>
          <div className="flex items-center gap-1">
            <h3 className="font-medium text-slate-800">Autenticación de dos factores</h3>
            <HelpTip label="Autenticación de dos factores">{HELP.mfa}</HelpTip>
          </div>
          <p className="text-xs text-slate-500">{user?.email}</p>
        </div>
      </div>

      {message && <ErrorBanner message={message} variant="success" className="mb-4" />}

      {error && <ErrorBanner message={error} className="mb-4" />}

      {/* Paso 1: Generar QR */}
      {step === 'idle' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Activa el MFA para proteger tu cuenta con Google Authenticator o Authy.
          </p>
          <button onClick={handleGenerateQR} disabled={loading}
            className="btn-primary flex items-center gap-2">
            <QrCode size={16} />
            {loading ? 'Generando...' : 'Generar código QR'}
          </button>
        </div>
      )}

      {/* Paso 2: Escanear QR */}
      {step === 'scan' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Escanea este código QR con tu app autenticadora:
          </p>
          {qrCode && (
            <div className="flex justify-center">
              <img src={qrCode} alt="QR MFA" width={192} height={192} className="w-48 h-48 rounded-lg border border-slate-200" />
            </div>
          )}
          <p className="text-xs text-slate-500 text-center">
            Clave manual: <span className="font-mono text-slate-600">{secret}</span>
          </p>
          <button onClick={() => setStep('verify')} className="btn-primary w-full">
            Ya escaneé el QR →
          </button>
        </div>
      )}

      {/* Paso 3: Verificar */}
      {step === 'verify' && (
        <form className="space-y-4" onSubmit={handleEnableMfa}>
          <p className="text-sm text-slate-600">
            Ingresa el código de 6 dígitos de tu app para confirmar:
          </p>
          <input
            type="text"
            aria-label="Código de verificación MFA de 6 dígitos"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            value={token}
            onChange={e => setToken(normalizeMfaCode(e.target.value))}
            className="input-field text-center text-2xl tracking-widest"
          />
          <button
            type="submit"
            disabled={loading || token.length !== 6}
            className="btn-primary w-full disabled:opacity-50"
          >
            {loading ? 'Verificando...' : 'Activar MFA'}
          </button>
        </form>
      )}

      {/* Paso 4: MFA activo — desactivar */}
      {step === 'done' && recoveryCodes && (
        <RecoveryCodesReveal
          codes={recoveryCodes}
          continueLabel="Ya guardé mis códigos"
          onContinue={() => setRecoveryCodes(null)}
        />
      )}

      {step === 'done' && !recoveryCodes && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck size={18} />
            <p className="text-sm font-medium">MFA activo</p>
          </div>
          <p className="text-sm text-slate-600">
            Para desactivar el MFA ingresa un código válido de tu app:
          </p>
          <form className="space-y-4" onSubmit={handleDisableMfa}>
            <input
              type="text"
              aria-label="Código de verificación MFA de 6 dígitos para desactivar"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              value={token}
              onChange={e => setToken(normalizeMfaCode(e.target.value))}
              className="input-field text-center text-2xl tracking-widest"
            />
            <button
              type="submit"
              disabled={loading || token.length !== 6}
              className="btn-secondary flex items-center gap-2 disabled:opacity-50"
            >
              <ShieldOff size={16} />
              {loading ? 'Desactivando...' : 'Desactivar MFA'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

// Issue #124: sección visible solo para el profesional autorizado
// (profile.canInvite) -- sin jerarquía de roles, es el único que puede
// emitir códigos de invitación para que un nuevo profesional se registre
// en /signup. Mismo patrón de card+useMutation que el resto de la página.
function InviteCard() {
  const createInvitationMutation = useCreateInvitation();
  const error = createInvitationMutation.isError
    ? getApiErrorMessage(
        createInvitationMutation.error,
        'No se pudo generar el código de invitación.',
      )
    : '';
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const handleGenerate = () => {
    setCopied(false);
    setCopyFailed(false);
    createInvitationMutation.mutate();
  };

  const handleCopy = async () => {
    if (!createInvitationMutation.data) return;
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(createInvitationMutation.data.code);
      setCopied(true);
    } catch {
      // Si el portapapeles no está disponible, se avisa al usuario; el código
      // sigue visible en pantalla para copiarlo a mano.
      setCopyFailed(true);
    }
  };

  return (
    <div className="card mb-6 break-inside-avoid">
      <div className="flex items-center gap-3 mb-6">
        <div className="bg-sage-50 p-3 rounded-lg">
          <UserPlus size={22} className="text-sage-600 dark:text-sage-400" />
        </div>
        <div>
          <div className="flex items-center gap-1">
            <h3 className="font-medium text-slate-800">Generar invitación</h3>
            <HelpTip label="Generar invitación">{HELP.invitation}</HelpTip>
          </div>
          <p className="text-xs text-slate-500">
            Crea un código para que un nuevo profesional se registre en Umbral
          </p>
        </div>
      </div>

      {error && <ErrorBanner message={error} className="mb-4" />}

      {createInvitationMutation.data ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 bg-slate-50 rounded-lg px-4 py-3">
            <span className="font-mono text-lg text-slate-800 tracking-wide">
              {createInvitationMutation.data.code}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="btn-secondary flex items-center gap-2 shrink-0"
            >
              <Copy size={14} />
              {copied ? 'Copiado' : copyFailed ? 'No se pudo copiar' : 'Copiar'}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Expira el{' '}
            {formatChileShortDateTime(createInvitationMutation.data.expiresAt)}
          </p>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={createInvitationMutation.isPending}
            className="btn-secondary disabled:opacity-50"
          >
            {createInvitationMutation.isPending ? 'Generando...' : 'Generar otro código'}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={createInvitationMutation.isPending}
          className="btn-primary disabled:opacity-50"
        >
          {createInvitationMutation.isPending ? 'Generando...' : 'Generar código de invitación'}
        </button>
      )}
    </div>
  );
}

// PR2a (session-calendar-view, design.md "Decision: SettingsPage split"):
// extraído de SettingsPage.tsx -- esta página cubre MFA, historial de
// seguridad y el panel de Google Calendar (account-settings Req: Security
// Section Scope). El nombre/email/password quedaron en ProfilePage.
// issue #497: aviso (no bloqueante) de una sincronización con Google Calendar
// que está fallando; el backend reintenta solo en el siguiente ciclo.
function CalendarSyncWarning({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2">
      <AlertCircle size={14} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
      <p className="text-xs text-amber-700 dark:text-amber-300">{message}</p>
    </div>
  );
}

export default function SecurityPage() {
  const [searchParams] = useSearchParams();

  // Issue #78 (PR 3) + #122: estado de la conexión con Google Calendar via
  // useCalendarStatus (GET /calendar-integration/status por separado del
  // GET /profile de abajo -- vive en su propio módulo,
  // CalendarIntegrationController, no en ProfileService).
  const {
    data: calendarStatus,
    isLoading: calendarStatusLoading,
    refetch: refetchCalendarStatus,
  } = useCalendarStatus();
  const connectCalendarMutation = useConnectCalendar();
  const disconnectCalendarMutation = useDisconnectCalendar();
  const calendarLoading =
    connectCalendarMutation.isPending || disconnectCalendarMutation.isPending;
  // Un solo banner para ambas acciones: cada una resetea la otra antes de
  // empezar (equivale al setCalendarError('') original).
  const calendarError = connectCalendarMutation.isError
    ? getApiErrorMessage(
        connectCalendarMutation.error,
        'No se pudo iniciar la conexión con Google Calendar.',
      )
    : disconnectCalendarMutation.isError
      ? getApiErrorMessage(
          disconnectCalendarMutation.error,
          'No se pudo desconectar Google Calendar.',
        )
      : '';
  // ?calendar=connected|error llega desde el 302 de
  // CalendarIntegrationController.callback (design.md "The OAuth callback
  // is unauthenticated") -- el banner es puramente de la URL de retorno, no
  // repite lo que ya cuenta calendarStatus. El backend todavía redirige a
  // `/settings` hasta que PR2b actualice CALENDAR_RETURN_PATH; App.tsx
  // mantiene `/settings` -> `/security` (Navigate replace) para ese período
  // de transición.
  const calendarReturn = searchParams.get('calendar');

  // Issue #76 (PR B, follow-up), ahora vía useProfile compartido con
  // ProfilePage: solo se usa mfaEnabled del payload de /profile (a través
  // de MfaCard) para decidir el paso inicial del asistente de MFA.
  const { data: profile, isLoading: checkingStatus } = useProfile();

  // El historial es informativo y no bloquea el resto de la pantalla, pero el
  // fallo se avisa: en una pantalla de seguridad no puede desaparecer el
  // historial en silencio.
  const { data: mfaHistoryData, isError: mfaHistoryError, refetch: refetchMfaHistory } =
    useMfaHistory();
  const mfaHistory = mfaHistoryData ?? [];

  const handleConnectGoogle = () => {
    disconnectCalendarMutation.reset();
    connectCalendarMutation.mutate(undefined, {
      onSuccess: ({ url }) => {
        window.location.href = url;
      },
    });
  };

  const handleDisconnectGoogle = () => {
    connectCalendarMutation.reset();
    disconnectCalendarMutation.mutate();
  };

  return (
    <div className="p-4 sm:p-8">
      <div className="mb-8">
        <h2 className="font-display text-3xl text-slate-900">Seguridad</h2>
        <p className="text-slate-500 text-sm mt-1">
          Configura el doble factor de autenticación (MFA)
        </p>
      </div>

      {/* Masonry de 2 columnas, mismo patrón que ProfilePage: cada card usaba
          su propio max-w-lg sin mx-auto y quedaba pegada al navbar,
          desperdiciando el resto del viewport en pantallas grandes. Con
          columns-2 el navegador acomoda cada card en la columna con más
          espacio libre (por eso break-inside-avoid en cada una, para que no
          se corten entre columnas). */}
      <div className="max-w-6xl columns-1 lg:columns-2 gap-6">
        {checkingStatus ? (
          <div className="card mb-6 break-inside-avoid">
            <p className="text-sm text-slate-500">Verificando estado de MFA...</p>
          </div>
        ) : (
          <MfaCard profile={profile} onMfaChanged={() => void refetchMfaHistory()} />
        )}

        {mfaHistoryError && (
          <ErrorBanner
            message="No se pudo cargar el historial de seguridad. Intenta recargar la página."
            className="mb-6 break-inside-avoid"
          />
        )}

        {mfaHistory.length > 0 && (
          <div className="card mb-6 break-inside-avoid">
            <div className="flex items-center gap-1 mb-1">
              <h3 className="font-medium text-slate-800">Historial de seguridad</h3>
              <HelpTip label="Historial de seguridad">{HELP.securityHistory}</HelpTip>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Cuándo y desde qué dispositivo se activó o desactivó el MFA de esta cuenta.
            </p>
            <ul className="space-y-3">
              {mfaHistory.map((entry, index) => (
                <li key={index} className="text-xs border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                  <p className="text-slate-700 font-medium">
                    {MFA_HISTORY_LABELS[entry.action] ?? entry.action}
                  </p>
                  <p className="text-slate-500 mt-0.5">
                    {formatChileShortDateTime(entry.createdAt)}
                    {entry.ipAddress ? ` · ${entry.ipAddress}` : ''}
                  </p>
                  {entry.userAgent && (
                    <p className="text-slate-500 mt-0.5 break-all">{entry.userAgent}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {profile?.canInvite && <InviteCard />}

        <div className="card mb-6 break-inside-avoid">
          <div className="flex items-center gap-3 mb-6">
            <div className="bg-sage-50 p-3 rounded-lg">
              <Calendar size={22} className="text-sage-600 dark:text-sage-400" />
            </div>
            <div>
              <div className="flex items-center gap-1">
                <h3 className="font-medium text-slate-800">Google Calendar</h3>
                <HelpTip label="Google Calendar">{HELP.googleCalendar}</HelpTip>
              </div>
              <p className="text-xs text-slate-500">
                Refleja tus sesiones agendadas en tu Google Calendar personal
              </p>
            </div>
          </div>

          {calendarReturn === 'connected' && (
            <ErrorBanner
              variant="success"
              className="mb-4"
              message="Tu cuenta de Google Calendar quedó conectada."
            />
          )}
          {calendarReturn === 'error' && (
            <ErrorBanner
              className="mb-4"
              message="No se pudo conectar tu cuenta de Google Calendar. Intenta nuevamente."
            />
          )}
          {calendarError && <ErrorBanner message={calendarError} className="mb-4" />}

          {calendarStatusLoading ? (
            <p className="text-sm text-slate-500">Verificando estado de Google Calendar...</p>
          ) : !calendarStatus ? (
            // Sin conocer el estado real no se ofrece "Conectar": una cuenta ya
            // conectada se vería como si no lo estuviera.
            <ErrorBanner
              icon
              message="No se pudo verificar el estado de Google Calendar."
              onRetry={() => void refetchCalendarStatus()}
            />
          ) : calendarStatus.status === 'CONNECTED' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck size={18} />
                <p className="text-sm font-medium">Conectado</p>
              </div>
              <p className="text-sm text-slate-500">
                {calendarStatus.lastSyncAt
                  ? `Última sincronización: ${formatChileShortDateTime(calendarStatus.lastSyncAt)}`
                  : 'Primera sincronización pendiente.'}
              </p>
              {calendarStatus.failedEvents > 0 && (
                <CalendarSyncWarning
                  message={
                    calendarStatus.failedEvents === 1
                      ? '1 sesión no se pudo enviar a tu Google Calendar. Se reintentará automáticamente.'
                      : `${calendarStatus.failedEvents} sesiones no se pudieron enviar a tu Google Calendar. Se reintentará automáticamente.`
                  }
                />
              )}
              {calendarStatus.busySyncFailed && (
                <CalendarSyncWarning message="No se pudo leer la disponibilidad de tu Google Calendar. Se reintentará automáticamente." />
              )}
              <button
                type="button"
                onClick={handleDisconnectGoogle}
                disabled={calendarLoading}
                className="btn-secondary disabled:opacity-50"
              >
                {calendarLoading ? 'Desconectando...' : 'Desconectar'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Conecta tu cuenta de Google para ver tus sesiones de Umbral
                directamente en tu Google Calendar.
              </p>
              <button
                type="button"
                onClick={handleConnectGoogle}
                disabled={calendarLoading}
                className="btn-primary disabled:opacity-50"
              >
                {calendarLoading ? 'Conectando...' : 'Conectar con Google Calendar'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
