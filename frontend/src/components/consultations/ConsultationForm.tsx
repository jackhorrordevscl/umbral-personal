import ConfirmDialog from '../ui/ConfirmDialog';
import ErrorBanner from '../ui/ErrorBanner';
import FormField from '../ui/FormField';
import RichTextEditor from '../ui/RichTextEditor';
import { useDebouncedValue, usePatients } from '../../hooks/usePatients';
import { useCreateConsultation } from '../../hooks/useConsultations';
import { useUploadPatientDocument } from '../../hooks/usePatientDocuments';
import type { Patient } from '../../types/patient';
import { buildLocalISO } from '../../utils/datetime';
import { isValidTimeString } from '../../utils/availability';
import { getApiErrorMessage } from '../../utils/api-error';
import { activateOnKey } from '../../utils/activate-on-key';
import { ALLOWED_SUMMARY_EXTENSIONS } from '../../utils/consultation-summary';
import axios from 'axios';
import { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';

// issue #290: el selector ya no carga todos los pacientes: busca en el
// servidor (con espera) y muestra a lo más esta cantidad de resultados.
const PATIENT_OPTIONS_PAGE_SIZE = 20;
const PATIENT_SEARCH_DEBOUNCE_MS = 300;
// Sugerencia de usuarios: muchos terapeutas ya llevan su propio registro de
// sesión (Word/PDF) y quieren adjuntarlo tal cual, en vez de reescribir todo
// en los campos de texto. Se sube atado a esta consulta (consultationGroupId,
// ver migración add_consultation_summary_document) reusando el módulo de
// documentos existente (cifrado + validación real de contenido).

interface ConsultationFormProps {
  /** Fecha de sesión precargada (ej. desde el día seleccionado en el calendario). */
  initialDate?: string;
  /** Hora de sesión precargada (ej. desde el día seleccionado en el calendario). */
  initialTime?: string;
  /** Paciente preseleccionado (ej. el que se está viendo en Consultas). */
  initialPatient?: Patient;
  onSuccess: () => void;
  onCancel: () => void;
}

// Extraído de ConsultationsPage (session-calendar-view PR3) para reutilizarse
// tanto en la página de Consultas como en el modal de detalle de día del
// calendario (PR4). Sin cambio de comportamiento respecto al form inline
// original: mismos ids de campo, mismas validaciones, mismo flujo de envío.
export default function ConsultationForm({
  initialDate,
  initialTime,
  initialPatient,
  onSuccess,
  onCancel,
}: ConsultationFormProps) {
  const emptyForm = {
    patientId: '', sessionDate: initialDate ?? '', sessionTime: initialTime ?? '09:00',
    consultReason: '', intervention: '', agreements: '',
    nextSessionDate: '', nextSessionTime: '09:00',
    sessionType: 'IN_PERSON',
  };

  const [form, setForm] = useState({ ...emptyForm, patientId: initialPatient?.id ?? '' });
  const [formError, setFormError] = useState('');
  const [summaryFile, setSummaryFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // La sesión clínica ya se guardó pero el adjunto falló -- se retiene el
  // groupId para poder reintentar SOLO la subida sin duplicar la consulta
  // (mismo criterio que emitCalendarSync/emitPaymentCharge en el backend:
  // lo accesorio nunca revierte ni bloquea lo clínico).
  const [pendingUploadGroupId, setPendingUploadGroupId] = useState<string | null>(null);
  // The patient's treatment is closed: the server asks for an explicit reopen.
  const [confirmReopen, setConfirmReopen] = useState(false);

  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(initialPatient ?? null);
  const debouncedPatientSearch = useDebouncedValue(patientSearch.trim(), PATIENT_SEARCH_DEBOUNCE_MS);
  const isSearching = patientSearch.trim() !== '';
  const {
    data: patientsPage,
    isLoading: patientsLoading,
    isFetching: patientsFetching,
    isError: patientsError,
    refetch: refetchPatients,
  } = usePatients({ page: 1, pageSize: PATIENT_OPTIONS_PAGE_SIZE, search: debouncedPatientSearch });
  // Con keepPreviousData, mientras llega la búsqueda nueva `patientsPage` aún
  // trae la anterior: se atenúa en vez de mostrarla como si fuera definitiva.
  const searchPending = patientSearch.trim() !== debouncedPatientSearch || patientsFetching;
  const searchResults = patientsPage?.data ?? [];
  // El paciente elegido se conserva como opción aunque una búsqueda posterior
  // ya no lo incluya en los resultados (si no, el select perdería su valor).
  const patients = useMemo(() => {
    const results = patientsPage?.data ?? [];
    return selectedPatient && !results.some((p) => p.id === selectedPatient.id)
      ? [selectedPatient, ...results]
      : results;
  }, [patientsPage, selectedPatient]);
  const hiddenPatients = Math.max(0, (patientsPage?.total ?? 0) - (patientsPage?.data.length ?? 0));
  // Un refetch fallido conserva la lista ya cargada: solo se bloquea el select
  // cuando no hay pacientes que mostrar (issue #346).
  const patientsUnavailable = patientsError && patients.length === 0;
  const choosePatient = (p: Patient) => {
    setForm({ ...form, patientId: p.id });
    setSelectedPatient(p);
    setPatientSearch('');
  };
  const createMutation = useCreateConsultation();
  const uploadMutation = useUploadPatientDocument(form.patientId || undefined);

  const runUpload = async (groupId: string) => {
    if (!summaryFile) return;
    try {
      await uploadMutation.mutateAsync({
        file: summaryFile,
        type: 'SESSION_SUMMARY',
        consultationGroupId: groupId,
      });
      setPendingUploadGroupId(null);
    } catch (uploadErr) {
      setPendingUploadGroupId(groupId);
      setFormError(getApiErrorMessage(uploadErr, 'La sesión se guardó, pero no se pudo subir el archivo adjunto.'));
      return;
    }
    setForm(emptyForm);
    setSummaryFile(null);
    setFormError('');
    onSuccess();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // El registro clínico ya se guardó, solo falta reintentar el adjunto.
    if (pendingUploadGroupId) {
      await runUpload(pendingUploadGroupId);
      return;
    }

    if (!form.patientId) { setFormError('Selecciona un paciente'); return; }
    if (!form.sessionDate) { setFormError('La fecha de sesión es obligatoria'); return; }
    if (!isValidTimeString(form.sessionTime)) { setFormError('La hora de la sesión no es válida'); return; }
    if (!form.consultReason.trim()) { setFormError('El motivo de consulta es obligatorio'); return; }
    if (!form.intervention.trim()) { setFormError('La intervención es obligatoria'); return; }
    if (form.nextSessionDate && !isValidTimeString(form.nextSessionTime)) {
      setFormError('La hora de la próxima sesión no es válida');
      return;
    }
    setFormError('');
    await saveConsultation(false);
  };

  const saveConsultation = async (reopenPatient: boolean) => {
    try {
      const created = await createMutation.mutateAsync({
        patientId: form.patientId,
        sessionDate: buildLocalISO(form.sessionDate, form.sessionTime),
        consultReason: form.consultReason,
        intervention: form.intervention,
        agreements: form.agreements,
        nextSessionDate: form.nextSessionDate
          ? buildLocalISO(form.nextSessionDate, form.nextSessionTime)
          : undefined,
        sessionType: form.sessionType,
        ...(reopenPatient ? { reopenPatient: true } : {}),
      });

      if (summaryFile) {
        await runUpload(created.groupId);
        return;
      }

      setForm(emptyForm);
      setFormError('');
      onSuccess();
    } catch (err) {
      if (
        axios.isAxiosError(err) &&
        err.response?.status === 409 &&
        err.response.data?.code === 'PATIENT_TREATMENT_CLOSED'
      ) {
        setConfirmReopen(true);
        return;
      }
      setFormError(getApiErrorMessage(err, 'Error al guardar sesión'));
    }
  };

  if (pendingUploadGroupId) {
    return (
      <form onSubmit={handleSubmit}>
        <p className="text-sm text-slate-600 mb-4">
          La sesión ya quedó guardada. Solo falta reintentar la subida del archivo adjunto.
        </p>
        <p className="text-sm font-medium text-slate-800 mb-4">{summaryFile?.name}</p>
        {formError && <ErrorBanner icon message={formError} className="mb-4" />}
        <div className="flex gap-3">
          <button type="submit" className="btn-primary" disabled={uploadMutation.isPending}>
            {uploadMutation.isPending ? 'Subiendo...' : 'Reintentar subida'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setPendingUploadGroupId(null);
              setSummaryFile(null);
              setForm(emptyForm);
              setFormError('');
              onSuccess();
            }}
          >
            Omitir y cerrar
          </button>
        </div>
      </form>
    );
  }

  return (
    <>
    <form onSubmit={handleSubmit}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormField id="consult-patientId" label="Paciente" required className="md:col-span-2">
          {/* Un select cerrado oculta los resultados de la búsqueda: mientras se
              escribe, un panel bajo el buscador lista las coincidencias y al
              elegir una vuelve el desplegable (el paciente elegido se conserva
              en `patients`). */}
          <div className="relative mb-2">
            <input
              type="search"
              className="input-field"
              placeholder="Buscar por nombre o RUT..."
              aria-label="Buscar paciente por nombre o RUT"
              value={patientSearch}
              disabled={patientsUnavailable}
              onChange={e => setPatientSearch(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setPatientSearch('');
                } else if (e.key === 'Enter' && isSearching) {
                  e.preventDefault();
                  if (!searchPending && searchResults[0]) choosePatient(searchResults[0]);
                }
              }}
            />
            {isSearching && !patientsUnavailable && (
              <div
                role="listbox"
                aria-label="Resultados de la búsqueda de pacientes"
                className="absolute left-0 right-0 top-full z-20 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-surface p-1 shadow-lg"
              >
                {searchResults.length > 0 ? (
                  <div className={searchPending ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
                    {searchResults.map((p: Patient) => (
                      <button
                        key={p.id}
                        type="button"
                        role="option"
                        aria-selected={p.id === form.patientId}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-sage-50 focus-visible:bg-sage-50 focus-visible:outline-none"
                        onClick={() => choosePatient(p)}
                      >
                        <span className="truncate font-medium text-slate-800">{p.fullName}</span>
                        <span className="shrink-0 text-xs tabular-nums text-slate-500">{p.rut}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="px-3 py-3 text-sm text-slate-500">
                    {searchPending ? 'Buscando...' : `Sin resultados para «${patientSearch.trim()}»`}
                  </p>
                )}
              </div>
            )}
          </div>
          <select id="consult-patientId" className="input-field" value={form.patientId}
            disabled={patientsLoading || patientsUnavailable}
            onChange={e => {
              setForm({ ...form, patientId: e.target.value });
              setSelectedPatient(patients.find((p: Patient) => p.id === e.target.value) ?? null);
              setPatientSearch('');
            }}>
            <option value="">
              {patientsLoading
                ? 'Cargando pacientes...'
                : patientsUnavailable
                  ? 'No se pudieron cargar los pacientes'
                  : 'Seleccionar paciente...'}
            </option>
            {patients.map((p: Patient) => (
              <option key={p.id} value={p.id}>{p.fullName} — {p.rut}</option>
            ))}
          </select>
          {hiddenPatients > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              Mostrando {patientsPage?.data.length} de {patientsPage?.total} pacientes. Escribe en el buscador para acotar.
            </p>
          )}
          {patientsError && (
            <ErrorBanner
              icon
              className="mt-2"
              message="No se pudieron cargar los pacientes."
              onRetry={() => void refetchPatients()}
            />
          )}
        </FormField>
        <FormField id="consult-sessionDate" label="Fecha de sesión" required>
          <input id="consult-sessionDate" type="date" className="input-field" value={form.sessionDate}
            onChange={e => setForm({ ...form, sessionDate: e.target.value })} />
        </FormField>
        <FormField id="consult-sessionTime" label="Hora de sesión" required>
          <input id="consult-sessionTime" type="time" className="input-field" value={form.sessionTime}
            onChange={e => setForm({ ...form, sessionTime: e.target.value })} />
        </FormField>
        <FormField id="consult-sessionType" label="Tipo de sesión">
          <select id="consult-sessionType" className="input-field" value={form.sessionType}
            onChange={e => setForm({ ...form, sessionType: e.target.value })}>
            <option value="IN_PERSON">Presencial</option>
            <option value="TELEMED">Telemedicina</option>
          </select>
        </FormField>
        <FormField id="consult-consultReason" label="Motivo de consulta" required className="md:col-span-2">
          <RichTextEditor id="consult-consultReason" ariaLabel="Motivo de consulta"
            placeholder="Describe el motivo principal de la sesión..."
            value={form.consultReason}
            onChange={html => setForm({ ...form, consultReason: html })} />
        </FormField>
        <FormField id="consult-intervention" label="Intervención realizada / Registro de evolución clínica" required className="md:col-span-2">
          <RichTextEditor id="consult-intervention" ariaLabel="Intervención realizada / Registro de evolución clínica"
            placeholder="Describe las técnicas e intervenciones realizadas durante la sesión..."
            value={form.intervention}
            onChange={html => setForm({ ...form, intervention: html })} />
        </FormField>
        <FormField id="consult-agreements" label="Tareas y acuerdos" className="md:col-span-2">
          <RichTextEditor id="consult-agreements" ariaLabel="Tareas y acuerdos"
            placeholder="Tareas asignadas, acuerdos terapéuticos, compromisos del paciente..."
            value={form.agreements}
            onChange={html => setForm({ ...form, agreements: html })} />
        </FormField>
        <FormField id="consult-nextSessionDate" label="Próxima sesión — Fecha">
          <input id="consult-nextSessionDate" type="date" className="input-field" value={form.nextSessionDate}
            onChange={e => setForm({ ...form, nextSessionDate: e.target.value })} />
        </FormField>
        <FormField id="consult-nextSessionTime" label="Próxima sesión — Hora">
          <input id="consult-nextSessionTime" type="time" className="input-field" value={form.nextSessionTime}
            onChange={e => setForm({ ...form, nextSessionTime: e.target.value })} />
        </FormField>
        <FormField id="consult-summaryFile" label="Registro de sesión propio (opcional)" className="md:col-span-2">
          <div
            className="border-2 border-dashed border-slate-200 rounded-xl p-4 text-center cursor-pointer hover:border-sage-300 transition-colors"
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => activateOnKey(() => fileInputRef.current?.click())(e)}
          >
            {summaryFile ? (
              <p className="text-sm text-sage-600 dark:text-sage-400 font-medium">{summaryFile.name}</p>
            ) : (
              <>
                <Upload size={20} className="text-slate-300 mx-auto mb-1" />
                <p className="text-xs text-slate-500">
                  Adjunta tu propio registro de la sesión (PDF o Word) en vez de completar los campos de arriba
                </p>
              </>
            )}
            <input
              id="consult-summaryFile"
              ref={fileInputRef}
              type="file"
              accept={ALLOWED_SUMMARY_EXTENSIONS.join(',')}
              className="hidden"
              onChange={e => setSummaryFile(e.target.files?.[0] ?? null)}
            />
          </div>
          {summaryFile && (
            <button
              type="button"
              className="text-xs text-slate-500 hover:text-slate-600 mt-1"
              onClick={() => { setSummaryFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}
            >
              Quitar archivo
            </button>
          )}
        </FormField>
      </div>
      {formError && <ErrorBanner icon message={formError} className="mt-4" />}
      <div className="flex gap-3 mt-6">
        <button type="submit" className="btn-primary" disabled={createMutation.isPending || uploadMutation.isPending}>
          {createMutation.isPending ? 'Guardando...' : uploadMutation.isPending ? 'Subiendo adjunto...' : 'Guardar sesión'}
        </button>
        <button type="button" onClick={onCancel} className="btn-secondary">Cancelar</button>
      </div>
    </form>
    {confirmReopen && (
      <ConfirmDialog
        title="Tratamiento cerrado"
        message="El paciente tiene el tratamiento cerrado. ¿Reabrirlo y agendar la consulta?"
        confirmLabel="Reabrir y agendar"
        onConfirm={() => {
          setConfirmReopen(false);
          void saveConsultation(true);
        }}
        onCancel={() => setConfirmReopen(false)}
      />
    )}
    </>
  );
}
