import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ClipboardPlus, Search, X, ChevronDown, ChevronUp, Pencil, AlertCircle, Copy, Check, Send, FileText, Download, Upload, RefreshCw } from 'lucide-react';
import DOMPurify from 'dompurify';
import Modal from '../components/ui/Modal';
import ErrorBanner from '../components/ui/ErrorBanner';
import FormField from '../components/ui/FormField';
import RichTextEditor from '../components/ui/RichTextEditor';
import ConsultationForm from '../components/consultations/ConsultationForm';
import PaymentStatusBadge from '../components/payments/PaymentStatusBadge';
import ReminderEmailStatusBadge from '../components/reminders/ReminderEmailStatusBadge';
import api from '../api/client';
import { useDebouncedValue, usePatient, usePatients } from '../hooks/usePatients';
import { useConsultations, useCorrectConsultation, useRegeneratePaymentLink, useRetryCharge } from '../hooks/useConsultations';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { usePatientDocuments, useUploadPatientDocument } from '../hooks/usePatientDocuments';
import { downloadDocument } from '../api/documents';
import { downloadBlob } from '../utils/download';
import type { Consultation, ConsultationHistory, Patient } from '../types/patient';
import { buildLocalISO, formatChileDateTime, formatChileDate } from '../utils/datetime';
import { isValidTimeString } from '../utils/availability';
import { getApiErrorMessage } from '../utils/api-error';
import { activateOnKey } from '../utils/activate-on-key';
import { ALLOWED_SUMMARY_EXTENSIONS } from '../utils/consultation-summary';
import HelpTip from "../components/ui/HelpTip";
import { HELP } from "../utils/helpTexts";

// Sugerencia de usuarios: el resumen de sesión que el terapeuta sube desde
// el modal de nueva consulta (ConsultationForm) aparece acá, atado a esta
// tarjeta puntual vía consultationGroupId -- no es un listado aparte de
// "documentos del paciente" (esos viven en PatientModal).
function SessionAttachment({ groupId, documents }: { groupId: string; documents: { id: string; fileName: string; consultationGroupId?: string | null }[] }) {
  const [error, setError] = useState('');
  const attachment = documents.find((d) => d.consultationGroupId === groupId);
  if (!attachment) return null;

  const handleDownload = async () => {
    try {
      const blob = await downloadDocument(attachment.id);
      downloadBlob(blob, attachment.fileName);
    } catch (e) {
      setError(getApiErrorMessage(e, 'Error al descargar el archivo'));
    }
  };

  return (
    <div className="pt-2 border-t border-slate-100">
      <button
        type="button"
        onClick={() => void handleDownload()}
        className="flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300"
      >
        <FileText size={13} />
        {attachment.fileName}
        <Download size={12} />
      </button>
      {error && <p className="text-xs text-red-500 dark:text-red-400 mt-1">{error}</p>}
    </div>
  );
}

// sdd/online-payment-integration PR 3 (T9.6): control manual de "copiar
// link" -- complementa el envío automático por email (spec.md "Automatic
// Payment-Link Email Delivery"); útil sobre todo cuando linkDelivery quedó
// en SKIPPED_NO_EMAIL/FAILED y el terapeuta necesita compartir el link por
// otro canal (WhatsApp, SMS, etc).
function CopyPaymentLinkButton({ paymentUrl }: { paymentUrl: string }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const handleCopy = async () => {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(paymentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Sin acceso al portapapeles (permiso denegado, contexto no seguro):
      // se avisa al usuario; el link sigue disponible copiando manualmente
      // desde el atributo title del botón.
      setCopyFailed(true);
      setTimeout(() => setCopyFailed(false), 2000);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={paymentUrl}
      className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors inline-flex items-center gap-1"
    >
      {copied ? <Check size={11} /> : <Copy size={11} />}
      {copied ? 'Copiado' : copyFailed ? 'No se pudo copiar' : 'Copiar link de pago'}
    </button>
  );
}

// Reenvío manual del email de payment-link (PaymentsController.resendLink,
// POST /payments/:groupId/resend-link) -- complementa el botón de copiar
// para el caso en que el terapeuta prefiere que el paciente lo reciba por
// correo de nuevo (link vencido en la bandeja, paciente lo perdió, etc.).
function ResendPaymentLinkButton({ groupId }: { groupId: string }) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  const handleResend = async () => {
    setStatus('sending');
    try {
      await api.post(`/payments/${groupId}/resend-link`);
      setStatus('sent');
      setTimeout(() => setStatus('idle'), 2000);
    } catch (err) {
      setErrorMessage(getApiErrorMessage(err, 'No se pudo reenviar el link de pago.'));
      setStatus('error');
      setTimeout(() => setStatus('idle'), 3000);
    }
  };

  const label =
    status === 'sending' ? 'Enviando...' :
    status === 'sent' ? 'Enviado' :
    status === 'error' ? 'Error al reenviar' :
    'Reenviar link de pago';

  return (
    <button
      type="button"
      onClick={() => void handleResend()}
      disabled={status === 'sending'}
      title={status === 'error' ? errorMessage : 'Reenviar el link de pago al email del paciente'}
      className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors inline-flex items-center gap-1 disabled:opacity-50"
    >
      {status === 'sent' ? <Check size={11} /> : <Send size={11} />}
      {label}
    </button>
  );
}

// Issue #425: con un pago rechazado o anulado el link vigente queda inservible
// y no había forma de emitir otro. PATCH /payments/:groupId con el monto
// actual anula la orden anterior, crea una nueva y la envía por email. Como
// invalida un link que el paciente aún podría tener, se pide confirmación.
function RegeneratePaymentLinkButton({ groupId, amount }: { groupId: string; amount: number }) {
  const regenerate = useRegeneratePaymentLink();
  const [confirming, setConfirming] = useState(false);

  const handleConfirm = () => {
    setConfirming(false);
    regenerate.mutate({ groupId, amount });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirming(true)}
        disabled={regenerate.isPending}
        title={regenerate.isError ? getApiErrorMessage(regenerate.error, 'No se pudo generar el nuevo link.') : 'Anular el link actual y enviar uno nuevo al paciente'}
        className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors inline-flex items-center gap-1 disabled:opacity-50"
      >
        <RefreshCw size={11} />
        {regenerate.isPending ? 'Generando...' : 'Generar nuevo link'}
      </button>
      {regenerate.isError && (
        <ErrorBanner className="w-full" message={getApiErrorMessage(regenerate.error, 'No se pudo generar el nuevo link.')} />
      )}
      {confirming && (
        <ConfirmDialog
          title="Generar nuevo link de pago"
          message="El link actual dejará de funcionar y se enviará un link nuevo al email del paciente. ¿Deseas continuar?"
          confirmLabel="Sí, generar"
          onConfirm={handleConfirm}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}

// Issue #271: cobro rechazado por la pasarela (ej. monto bajo el mínimo):
// sin paymentUrl no hay link que copiar/reenviar, así que se muestra el
// motivo y se permite reintentar la creación de la orden. El éxito o el
// nuevo rechazo se ve al refrescarse la lista (lastError actualizado).
//
// Issue #494: si Flow no confirmó si creó la orden, reintentar a ciegas puede
// dejar dos órdenes vivas bajo la misma sesión, así que se pide confirmar que
// se verificó en el panel de Flow.
function RetryChargeButton({ groupId, needsConfirmation }: { groupId: string; needsConfirmation: boolean }) {
  const retry = useRetryCharge();
  const [confirming, setConfirming] = useState(false);

  const handleConfirm = () => {
    setConfirming(false);
    retry.mutate({ groupId, confirmOrderNotCreated: true });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => (needsConfirmation ? setConfirming(true) : retry.mutate({ groupId }))}
        disabled={retry.isPending}
        title={retry.isError ? getApiErrorMessage(retry.error, 'No se pudo reintentar el cobro.') : 'Reintentar la creación del cobro'}
        className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors inline-flex items-center gap-1 disabled:opacity-50"
      >
        <RefreshCw size={11} />
        {retry.isPending ? 'Reintentando...' : retry.isError ? 'Error al reintentar' : 'Reintentar cobro'}
      </button>
      {retry.isError && (
        <ErrorBanner className="w-full" message={getApiErrorMessage(retry.error, 'No se pudo reintentar el cobro.')} />
      )}
      {confirming && (
        <ConfirmDialog
          title="Reintentar el cobro"
          message="Flow no confirmó si llegó a crear la orden de este cobro. Revisa en tu panel de Flow que no exista una orden con el identificador de esta sesión; si existe y se emite otra, el paciente podría recibir dos links de pago. ¿Verificaste que no existe?"
          confirmLabel="Sí, verifiqué"
          onConfirm={handleConfirm}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}

// Motivo/intervención/acuerdos a veces se extienden varios párrafos y hacían
// insufrible el scroll de cada tarjeta de sesión (feedback de usuarios); se
// trunca a 3 líneas y se deja expandir/colapsar por tarjeta.
const EXPANDABLE_TEXT_THRESHOLD = 180;

// issue #290: búsqueda de pacientes en el servidor, con página chica y espera.
const PATIENT_LIST_PAGE_SIZE = 20;
const PATIENT_SEARCH_DEBOUNCE_MS = 300;

// Issue #159: las notas clínicas se persisten como HTML enriquecido
// (whitelist p/br/strong/em/u/ul/ol/li, sanitizado en el backend -- ver
// clinical-note-sanitizer.util.ts). Se sanitiza de nuevo acá como defensa en
// profundidad antes de inyectarlo con dangerouslySetInnerHTML: no hay que
// confiar ciegamente en HTML ya persistido (podría venir de datos
// históricos, de un bug futuro en el backend, o de acceso directo a la DB).
//
// Issue #486: un texto que el backend no pudo descifrar llega como null (con
// `unreadableFields`); se muestra un aviso en vez de dejar la pantalla en blanco.
function sanitizeClinicalNoteHtml(html: string | null): string {
  if (html === null) return '<p><em>Texto no disponible</em></p>';
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'u', 'ul', 'ol', 'li'],
    ALLOWED_ATTR: [],
  });
}

function ExpandableText({ text }: { text: string | null }) {
  const [expanded, setExpanded] = useState(false);
  // El largo se mide sobre el texto plano (sin tags) para que el umbral de
  // "ver más" siga reflejando cuánto contenido real hay, no el HTML.
  const plainLength = (text ?? '').replace(/<[^>]+>/g, '').length;
  const isLong = plainLength > EXPANDABLE_TEXT_THRESHOLD;
  const safeHtml = useMemo(() => sanitizeClinicalNoteHtml(text), [text]);

  return (
    <div>
      <div
        className={`text-slate-800 [&_p]:m-0 [&_ul]:pl-5 [&_ol]:pl-5 [&_ul]:list-disc [&_ol]:list-decimal ${!expanded && isLong ? 'line-clamp-3' : ''}`}
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 mt-1"
        >
          {expanded ? (
            <>
              <ChevronUp size={12} />
              Ver menos
            </>
          ) : (
            <>
              <ChevronDown size={12} />
              Ver más
            </>
          )}
        </button>
      )}
    </div>
  );
}

export default function ConsultationsPage() {
  // Notificaciones de sesión (linkPath) llegan como
  // /consultations?patientId=X&consultationId=Y -- seedear el estado inicial
  // acá (lazy initializer, no useEffect) evita el parpadeo "sin paciente" +
  // el patrón de sincronizar estado derivado vía efecto que ya mordió a este
  // repo (ver PR2a session-calendar-view).
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedConsultationId = searchParams.get('consultationId');
  const openedFromLinkRef = useRef(false);

  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [selectedPatientId, setSelectedPatientId] = useState(
    () => searchParams.get('patientId') ?? '',
  );
  const [showPatientList, setShowPatientList] = useState(
    () => !searchParams.get('patientId'),
  );
  const [editingConsultation, setEditingConsultation] = useState<Consultation | null>(null);
  const [editError, setEditError] = useState('');
  const [editForm, setEditForm] = useState({
    sessionDate: '', sessionTime: '09:00',
    consultReason: '', intervention: '', agreements: '',
    nextSessionDate: '', nextSessionTime: '09:00',
    sessionType: 'IN_PERSON',
  });
  const [editSummaryFile, setEditSummaryFile] = useState<File | null>(null);
  const editFileInputRef = useRef<HTMLInputElement>(null);
  // Mismo criterio que ConsultationForm.runUpload: si la corrección se
  // guardó pero el adjunto falló, se retiene el groupId para reintentar
  // SOLO la subida sin volver a corregir la sesión.
  const [editPendingUploadGroupId, setEditPendingUploadGroupId] = useState<string | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<Set<string>>(new Set());

  // issue #290: el buscador consulta al servidor (con espera) y muestra una
  // página chica; ya no se carga ni se filtra la lista completa en el cliente.
  const debouncedSearch = useDebouncedValue(search.trim(), PATIENT_SEARCH_DEBOUNCE_MS);
  const {
    data: patientsPage,
    isError: patientsError,
    isLoading: patientsLoading,
  } = usePatients({
    page: 1,
    pageSize: PATIENT_LIST_PAGE_SIZE,
    search: debouncedSearch,
  });
  const patients = useMemo(() => patientsPage?.data ?? [], [patientsPage]);
  // El paciente elegido (también el que llega por ?patientId=) se resuelve por
  // id cuando no está entre los resultados visibles de la búsqueda.
  const patientInList = patients.find((p: Patient) => p.id === selectedPatientId);
  const { data: fetchedPatient } = usePatient(selectedPatientId || undefined, !patientInList);
  const selectedPatient = patientInList ?? fetchedPatient;

  const {
    data: consultations = [],
    isError: consultationsError,
    isSuccess: consultationsLoaded,
    isLoading: consultationsLoading,
    isFetching: consultationsFetching,
    refetch: refetchConsultations,
  } = useConsultations(selectedPatientId || undefined);
  const linkedRefetchedRef = useRef(false);
  const { data: patientDocuments = [] } = usePatientDocuments(selectedPatientId || undefined);

  const correctMutation = useCorrectConsultation();
  const editUploadMutation = useUploadPatientDocument(selectedPatientId || undefined);

  const closeEditModal = useCallback(() => {
    setEditingConsultation(null);
    setEditError('');
    setEditSummaryFile(null);
    setEditPendingUploadGroupId(null);
  }, []);

  const handleEditOpen = useCallback((c: Consultation) => {
    const sd = new Date(c.sessionDate);
    const nd = c.nextSessionDate ? new Date(c.nextSessionDate) : null;
    const toLocalDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
    const toLocalTime = (d: Date) => d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Santiago' });
    setEditForm({
      sessionDate: toLocalDate(sd),
      sessionTime: toLocalTime(sd),
      consultReason: c.consultReason ?? '',
      intervention: c.intervention ?? '',
      agreements: c.agreements ?? '',
      nextSessionDate: nd ? toLocalDate(nd) : '',
      nextSessionTime: nd ? toLocalTime(nd) : '09:00',
      sessionType: c.sessionType,
    });
    setEditingConsultation(c);
    setEditError('');
    setEditSummaryFile(null);
    setEditPendingUploadGroupId(null);
  }, []);

  const runEditUpload = useCallback(async (groupId: string) => {
    if (!editSummaryFile) return;
    try {
      await editUploadMutation.mutateAsync({
        file: editSummaryFile,
        type: 'SESSION_SUMMARY',
        consultationGroupId: groupId,
      });
    } catch (uploadErr) {
      setEditPendingUploadGroupId(groupId);
      setEditError(getApiErrorMessage(uploadErr, 'La corrección se guardó, pero no se pudo subir el archivo adjunto.'));
      return;
    }
    closeEditModal();
  }, [editSummaryFile, editUploadMutation, closeEditModal]);

  // Abre el modal de Corregir sesión una sola vez cuando la consulta
  // referenciada por la notificación (?consultationId=) termina de cargar --
  // openedFromLinkRef evita reabrirlo si el usuario lo cierra manualmente.
  useEffect(() => {
    if (!linkedConsultationId || openedFromLinkRef.current) return;
    // Issue #292: con datos cacheados la consulta nueva puede no estar aún; se
    // espera a que termine el fetch en curso y, si sigue sin aparecer, se
    // fuerza un refetch una vez antes de descartar el parámetro. El resultado
    // del propio refetch decide el cierre (no un re-render): si los datos no
    // cambian o el refetch falla, React Query no garantiza otro render y el
    // efecto no volvería a correr.
    if (!consultationsLoaded || consultationsFetching) return;

    const findTarget = (list: Consultation[] | undefined) =>
      list?.find((c: Consultation) => c.id === linkedConsultationId);
    const finish = (target: Consultation | undefined) => {
      if (openedFromLinkRef.current) return;
      openedFromLinkRef.current = true;
      if (target) handleEditOpen(target);
      setSearchParams(new URLSearchParams(), { replace: true });
    };

    const target = findTarget(consultations);
    if (!target && !linkedRefetchedRef.current) {
      linkedRefetchedRef.current = true;
      void refetchConsultations().then((r) => finish(findTarget(r.data)));
      return;
    }

    // react-hooks/set-state-in-effect: el cuerpo síncrono de un efecto no
    // puede llamar setState directo (fuerza un render en cascada) -- se
    // difiere en un timer, el patrón que la propia regla reconoce como
    // válido (no marca llamadas indirectas dentro de timers/callbacks).
    setTimeout(() => finish(target), 0);
  }, [consultations, consultationsLoaded, consultationsFetching, refetchConsultations, linkedConsultationId, handleEditOpen, setSearchParams]);

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingConsultation) return;

    // La corrección ya se guardó, solo falta reintentar el adjunto.
    if (editPendingUploadGroupId) {
      void runEditUpload(editPendingUploadGroupId);
      return;
    }

    if (!editForm.sessionDate) { setEditError('La fecha de sesión es obligatoria'); return; }
    if (!isValidTimeString(editForm.sessionTime)) { setEditError('La hora de la sesión no es válida'); return; }
    if (editForm.nextSessionDate && !isValidTimeString(editForm.nextSessionTime)) {
      setEditError('La hora de la próxima sesión no es válida');
      return;
    }
    if (!editForm.consultReason.trim()) { setEditError('El motivo de consulta es obligatorio'); return; }
    if (!editForm.intervention.trim()) { setEditError('La intervención es obligatoria'); return; }
    setEditError('');

    correctMutation.mutate(
      {
        id: editingConsultation.id,
        data: {
          sessionDate: buildLocalISO(editForm.sessionDate, editForm.sessionTime),
          consultReason: editForm.consultReason,
          intervention: editForm.intervention,
          agreements: editForm.agreements,
          nextSessionDate: editForm.nextSessionDate
            ? buildLocalISO(editForm.nextSessionDate, editForm.nextSessionTime)
            : null,
          sessionType: editForm.sessionType,
        },
      },
      {
        onSuccess: () => {
          if (editSummaryFile) {
            void runEditUpload(editingConsultation.groupId);
            return;
          }
          closeEditModal();
        },
        onError: (err: unknown) => {
          // Issue #41: banner rojo del propio formulario en vez de alert()
          // nativo, mismo patrón que formError arriba.
          setEditError(getApiErrorMessage(err, 'Error al corregir sesión'));
        },
      },
    );
  };

  const toggleHistory = (id: string) => {
    setExpandedHistory(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <div className="p-4 md:p-8 short:md:p-5">
      <div className="flex items-center justify-between mb-6 md:mb-8">
        <div>
          <h2 className="font-display text-2xl md:text-3xl text-slate-900">Consultas</h2>
          <p className="text-slate-500 text-sm mt-1">Registro clínico de sesiones</p>
        </div>
        <button onClick={() => setShowForm(!showForm)} aria-expanded={showForm} className="btn-primary flex items-center gap-2">
          <ClipboardPlus size={16} />
          <span className="hidden sm:inline">Nueva consulta</span>
          <span className="sm:hidden">Nueva</span>
        </button>
      </div>

      {(patientsError || consultationsError) && (
        <ErrorBanner
          icon
          className="mb-6"
          message={`No se pudieron cargar ${patientsError ? 'los pacientes' : 'las consultas'}. Reintenta más tarde.`}
        />
      )}

      {/* Formulario nueva consulta */}
      {showForm && (
        <div className="card mb-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-1">
              <h3 className="font-display text-xl text-slate-900">Registrar Sesión</h3>
              <HelpTip label="Registrar sesión">{HELP.registerSession}</HelpTip>
            </div>
            <button onClick={() => setShowForm(false)} className="text-slate-400 hover:text-slate-600" aria-label="Cerrar">
              <X size={20} />
            </button>
          </div>
          <ConsultationForm
            initialPatient={selectedPatient}
            onSuccess={() => setShowForm(false)}
            onCancel={() => setShowForm(false)}
          />
        </div>
      )}

      {/* Modal edición */}
      {editingConsultation && (
        <Modal
          onClose={closeEditModal}
          labelledBy="correct-consultation-title"
          className="max-w-2xl p-6 max-h-[90vh] overflow-auto"
        >
            <div className="flex items-start justify-between mb-2">
              <div>
                <div className="flex items-center gap-1">
                  <h3 id="correct-consultation-title" className="font-display text-xl text-slate-900">
                    Corregir Sesión
                  </h3>
                  <HelpTip label="Corregir sesión">{HELP.correctSession}</HelpTip>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  La versión actual quedará guardada en el historial de esta sesión.
                </p>
              </div>
              <button
                onClick={closeEditModal}
                aria-label="Cerrar"
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={20} />
              </button>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-4 flex gap-2">
              <AlertCircle size={14} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Por normativa clínica las sesiones no se eliminan ni sobreescriben. Esta corrección actualiza el registro y guarda un snapshot de la versión anterior para trazabilidad.
              </p>
            </div>
            {editPendingUploadGroupId ? (
              <form onSubmit={handleEditSubmit}>
                <p className="text-sm text-slate-600 mb-4">
                  La corrección ya quedó guardada. Solo falta reintentar la subida del archivo adjunto.
                </p>
                <p className="text-sm font-medium text-slate-800 mb-4">{editSummaryFile?.name}</p>
                {editError && <ErrorBanner icon message={editError} className="mb-4" />}
                <div className="flex gap-3">
                  <button type="submit" className="btn-primary" disabled={editUploadMutation.isPending}>
                    {editUploadMutation.isPending ? 'Subiendo...' : 'Reintentar subida'}
                  </button>
                  <button type="button" className="btn-secondary" onClick={closeEditModal}>
                    Omitir y cerrar
                  </button>
                </div>
              </form>
            ) : (
            <form onSubmit={handleEditSubmit}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField id="correct-sessionDate" label="Fecha de sesión">
                <input id="correct-sessionDate" type="date" className="input-field" value={editForm.sessionDate}
                  onChange={e => setEditForm({ ...editForm, sessionDate: e.target.value })} />
              </FormField>
              <FormField id="correct-sessionTime" label="Hora de sesión">
                <input id="correct-sessionTime" type="time" className="input-field" value={editForm.sessionTime}
                  onChange={e => setEditForm({ ...editForm, sessionTime: e.target.value })} />
              </FormField>
              <FormField id="correct-sessionType" label="Tipo de sesión">
                <select id="correct-sessionType" className="input-field" value={editForm.sessionType}
                  onChange={e => setEditForm({ ...editForm, sessionType: e.target.value })}>
                  <option value="IN_PERSON">Presencial</option>
                  <option value="TELEMED">Telemedicina</option>
                </select>
              </FormField>
              <FormField id="correct-consultReason" label="Motivo de consulta" className="md:col-span-2">
                <RichTextEditor id="correct-consultReason" ariaLabel="Motivo de consulta"
                  value={editForm.consultReason}
                  onChange={html => setEditForm({ ...editForm, consultReason: html })} />
              </FormField>
              <FormField id="correct-intervention" label="Intervención realizada" className="md:col-span-2">
                <RichTextEditor id="correct-intervention" ariaLabel="Intervención realizada"
                  value={editForm.intervention}
                  onChange={html => setEditForm({ ...editForm, intervention: html })} />
              </FormField>
              <FormField id="correct-agreements" label="Tareas y acuerdos" className="md:col-span-2">
                <RichTextEditor id="correct-agreements" ariaLabel="Tareas y acuerdos"
                  value={editForm.agreements}
                  onChange={html => setEditForm({ ...editForm, agreements: html })} />
              </FormField>
              <FormField id="correct-nextSessionDate" label="Próxima sesión — Fecha">
                <input id="correct-nextSessionDate" type="date" className="input-field" value={editForm.nextSessionDate}
                  onChange={e => setEditForm({ ...editForm, nextSessionDate: e.target.value })} />
              </FormField>
              <FormField id="correct-nextSessionTime" label="Próxima sesión — Hora">
                <input id="correct-nextSessionTime" type="time" className="input-field" value={editForm.nextSessionTime}
                  onChange={e => setEditForm({ ...editForm, nextSessionTime: e.target.value })} />
              </FormField>
              <FormField id="correct-summaryFile" label="Registro de sesión propio (opcional)" className="md:col-span-2">
                <div
                  className="border-2 border-dashed border-slate-200 rounded-xl p-4 text-center cursor-pointer hover:border-sage-300 transition-colors"
                  onClick={() => editFileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => activateOnKey(() => editFileInputRef.current?.click())(e)}
                >
                  {editSummaryFile ? (
                    <p className="text-sm text-sage-600 dark:text-sage-400 font-medium">{editSummaryFile.name}</p>
                  ) : (
                    <>
                      <Upload size={20} className="text-slate-300 mx-auto mb-1" />
                      <p className="text-xs text-slate-500">
                        Adjunta tu propio registro de la sesión (PDF o Word)
                      </p>
                    </>
                  )}
                  <input
                    id="correct-summaryFile"
                    ref={editFileInputRef}
                    type="file"
                    accept={ALLOWED_SUMMARY_EXTENSIONS.join(',')}
                    className="hidden"
                    onChange={e => setEditSummaryFile(e.target.files?.[0] ?? null)}
                  />
                </div>
                {editSummaryFile && (
                  <button
                    type="button"
                    className="text-xs text-slate-500 hover:text-slate-600 mt-1"
                    onClick={() => { setEditSummaryFile(null); if (editFileInputRef.current) editFileInputRef.current.value = ''; }}
                  >
                    Quitar archivo
                  </button>
                )}
              </FormField>
            </div>
            {editError && <ErrorBanner icon message={editError} className="mt-4" />}
            <div className="flex gap-3 mt-6">
              <button type="submit" className="btn-primary" disabled={correctMutation.isPending || editUploadMutation.isPending}>
                {correctMutation.isPending ? 'Guardando...' : editUploadMutation.isPending ? 'Subiendo adjunto...' : 'Guardar corrección'}
              </button>
              <button
                type="button"
                onClick={closeEditModal}
                className="btn-secondary"
              >
                Cancelar
              </button>
            </div>
            </form>
            )}
        </Modal>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="card p-0 overflow-hidden">
          <button
            onClick={() => setShowPatientList(!showPatientList)}
            aria-expanded={showPatientList}
            className="w-full p-4 border-b border-slate-100 flex items-center justify-between text-left"
          >
            <p className="font-medium text-slate-700 text-sm">
              {selectedPatient ? selectedPatient.fullName : 'Seleccionar paciente'}
            </p>
            {showPatientList
              ? <ChevronUp size={16} className="text-slate-400" />
              : <ChevronDown size={16} className="text-slate-400" />
            }
          </button>
          {showPatientList && (
            <>
              <div className="p-3 border-b border-slate-100">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input className="input-field pl-8 text-xs" placeholder="Buscar..."
                    aria-label="Buscar paciente para ver sus consultas"
                    value={search} onChange={e => setSearch(e.target.value)} />
                </div>
              </div>
              <div className="divide-y divide-slate-50 max-h-64 lg:max-h-96 overflow-auto scroll-hint">
                {patients.map((p: Patient) => (
                  <button key={p.id}
                    onClick={() => { setSelectedPatientId(p.id); setShowPatientList(false); }}
                    className={`w-full text-left px-4 py-3 hover:bg-cream-50 transition-colors ${
                      selectedPatientId === p.id ? 'bg-sage-50 border-l-2 border-sage-500' : ''
                    }`}>
                    <p className="text-sm font-medium text-slate-800">{p.fullName}</p>
                    <p className="text-xs text-slate-500">{p.rut}</p>
                  </button>
                ))}
                {patientsLoading && (
                  <p className="px-4 py-3 text-xs text-slate-500">Cargando pacientes...</p>
                )}
                {!patientsLoading && !patientsError && patients.length === 0 && (
                  <p className="px-4 py-3 text-xs text-slate-500">No se encontraron pacientes.</p>
                )}
              </div>
              {patientsPage && patientsPage.total > patients.length && (
                <p className="px-4 py-2 border-t border-slate-100 text-xs text-slate-500">
                  Mostrando {patients.length} de {patientsPage.total} pacientes. Escribe para acotar la búsqueda.
                </p>
              )}
            </>
          )}
        </div>

        <div className="lg:col-span-2 space-y-4">
          {!selectedPatientId ? (
            <div className="card flex items-center justify-center h-48">
              <p className="text-slate-500 text-sm text-center px-4">
                Selecciona un paciente para ver su historial
              </p>
            </div>
          ) : consultationsLoading ? (
            <div className="card flex items-center justify-center h-48">
              <p className="text-slate-500 text-sm">Cargando consultas...</p>
            </div>
          ) : consultationsError && consultations.length === 0 ? null : consultations.length === 0 ? (
            <div className="card flex items-center justify-center h-48">
              <p className="text-slate-500 text-sm">Sin consultas registradas</p>
            </div>
          ) : (
            consultations.map((c: Consultation) => {
              const isExpanded = expandedHistory.has(c.id);
              return (
                <div key={c.id}>
                  <div className="card">
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <p className="font-medium text-slate-800 text-sm md:text-base">
                          {formatChileDateTime(c.sessionDate, { hour24: true })}
                        </p>
                        <div className="flex flex-wrap gap-2 mt-1">
                          <span className={`text-xs px-2 py-0.5 rounded-full ${
                            c.sessionType === 'TELEMED' ? 'bg-blue-50 text-blue-600 dark:text-blue-400' : 'bg-sage-50 text-sage-600 dark:text-sage-400'
                          }`}>
                            {c.sessionType === 'TELEMED' ? 'Telemedicina' : 'Presencial'}
                          </span>
                          <PaymentStatusBadge payment={c.payment} />
                          <ReminderEmailStatusBadge status={c.reminderEmailStatus} />
                          {c.payment?.paymentUrl &&
                            (c.payment.status === 'PENDING' || c.payment.status === 'LATE') && (
                            <>
                              <CopyPaymentLinkButton paymentUrl={c.payment.paymentUrl} />
                              <ResendPaymentLinkButton groupId={c.payment.groupId} />
                              <RegeneratePaymentLinkButton groupId={c.payment.groupId} amount={c.payment.amount} />
                            </>
                          )}
                          {c.payment && !c.payment.paymentUrl &&
                            (c.payment.status === 'PENDING' || c.payment.status === 'LATE') && (
                            <>
                              <span
                                className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-600 dark:text-red-400 max-w-full truncate"
                                title={c.payment.lastError ?? undefined}
                              >
                                {c.payment.orderOutcomeUncertain
                                  ? 'Cobro no generado: resultado incierto en Flow'
                                  : c.payment.lastError
                                    ? `Cobro no generado: ${c.payment.lastError}`
                                    : 'Cobro no generado'}
                              </span>
                              <RetryChargeButton
                                groupId={c.payment.groupId}
                                needsConfirmation={c.payment.orderOutcomeUncertain === true}
                              />
                            </>
                          )}
                          {c.history.length > 0 && (
                            <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
                              {c.history.length} corrección{c.history.length > 1 ? 'es' : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      <button onClick={() => handleEditOpen(c)}
                        disabled={!!c.unreadableFields?.length}
                        className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        title={c.unreadableFields?.length ? 'No se puede corregir: hay textos que no se pueden leer' : 'Corregir sesión'}
                        aria-label={`Corregir sesión del ${formatChileDateTime(c.sessionDate, { hour24: true })}`}>
                        <Pencil size={14} />
                      </button>
                    </div>
                    <div className="space-y-3 text-sm">
                      <div>
                        <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Motivo</p>
                        <ExpandableText text={c.consultReason} />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Intervención</p>
                        <ExpandableText text={c.intervention} />
                      </div>
                      {(c.agreements || c.unreadableFields?.includes('agreements')) && (
                        <div>
                          <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Acuerdos</p>
                          <ExpandableText text={c.agreements} />
                        </div>
                      )}
                      {c.nextSessionDate && (
                        <div className="pt-2 border-t border-slate-100">
                          <p className="text-xs text-slate-500">
                            Próxima sesión: <span className="font-medium text-slate-600">
                              {formatChileDate(c.nextSessionDate, { hour24: true })}
                            </span>
                          </p>
                        </div>
                      )}
                      <p className="text-xs text-slate-500">Terapeuta: {c.therapist?.name}</p>
                      <SessionAttachment groupId={c.groupId} documents={patientDocuments} />
                    </div>

                    {c.history.length > 0 && (
                      <button
                        onClick={() => toggleHistory(c.id)}
                        aria-expanded={isExpanded}
                        className="mt-3 pt-3 border-t border-slate-100 w-full flex items-center gap-1 text-xs text-slate-500 hover:text-slate-600 transition-colors"
                      >
                        {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        {isExpanded ? 'Ocultar' : 'Ver'} historial de correcciones ({c.history.length})
                      </button>
                    )}
                  </div>

                  {isExpanded && c.history.map((h: ConsultationHistory) => (
                    <div key={h.id} className="card mt-2 ml-4 opacity-60 border-dashed border-amber-200 bg-amber-50/30">
                      <div className="mb-2">
                        <p className="text-xs font-medium text-slate-600">
                          {formatChileDateTime(h.snapshot.sessionDate, { hour24: true })}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Corregido el {formatChileDateTime(h.editedAt, { hour24: true })} por {h.editedBy.name}
                        </p>
                      </div>
                      <div className="space-y-2 text-xs text-slate-600">
                        <div>
                          <p className="font-medium text-slate-500 uppercase tracking-wide mb-0.5">Motivo</p>
                          <div
                            className="[&_p]:m-0 [&_ul]:pl-5 [&_ol]:pl-5 [&_ul]:list-disc [&_ol]:list-decimal"
                            dangerouslySetInnerHTML={{ __html: sanitizeClinicalNoteHtml(h.snapshot.consultReason) }}
                          />
                        </div>
                        <div>
                          <p className="font-medium text-slate-500 uppercase tracking-wide mb-0.5">Intervención</p>
                          <div
                            className="[&_p]:m-0 [&_ul]:pl-5 [&_ol]:pl-5 [&_ul]:list-disc [&_ol]:list-decimal"
                            dangerouslySetInnerHTML={{ __html: sanitizeClinicalNoteHtml(h.snapshot.intervention) }}
                          />
                        </div>
                        {(h.snapshot.agreements || h.unreadableFields?.includes('agreements')) && (
                          <div>
                            <p className="font-medium text-slate-500 uppercase tracking-wide mb-0.5">Acuerdos</p>
                            <div
                              className="[&_p]:m-0 [&_ul]:pl-5 [&_ol]:pl-5 [&_ul]:list-disc [&_ol]:list-decimal"
                              dangerouslySetInnerHTML={{ __html: sanitizeClinicalNoteHtml(h.snapshot.agreements ?? null) }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}