// Textos de ayuda contextual (ícono "?" de HelpTip). Explican para qué sirve
// cada opción y qué se hace en ella. Deben describir lo que el sistema hace
// realmente: si cambia el comportamiento, actualiza el texto.

export const HELP = {
  patientConsents:
    "Registra que el paciente firmó el consentimiento informado para atenderse de forma presencial, por telemedicina o ambas. Estas casillas no definen la modalidad de las sesiones: solo dejan constancia del consentimiento (Ley 21.719), y sin un consentimiento vigente no se pueden registrar sesiones. Si adjuntas el documento firmado en «Documentos legales», el consentimiento se registra solo y no necesitas marcar la casilla.",
  patientConsentsStatus:
    "Indica si el paciente otorgó el consentimiento informado para atención presencial y para telemedicina. En verde está registrado como otorgado; en ámbar, pendiente. Se registra al subir el documento firmado o al marcarlo en «Editar». Un consentimiento marcado sin documento queda otorgado igual: revisa en «Documentos legales» que esté el respaldo firmado.",
  patientDocuments:
    "Documentos firmados por el paciente: consentimiento informado (atención presencial), acuerdo de telemedicina, asentimiento de un NNA u otros. Al subir un consentimiento o un acuerdo de telemedicina, el consentimiento queda registrado como otorgado.",
  sessionAmount:
    "Monto que se cobra al paciente por cada sesión que registres. Si tienes la cuenta de pagos conectada, al registrar la sesión se crea el cobro con este monto y se envía el enlace de pago al email del paciente (o de su representante, si es NNA). Déjalo vacío (o en 0) si no quieres cobro automático. El monto de una sesión puntual se ajusta desde Consultas.",
  guardians:
    "Personas que representan legalmente al paciente NNA (hasta 2). Marca «Consiente» en quien puede otorgar el consentimiento informado: en un NNA, el consentimiento solo se registra a través de un representante con esa facultad. También puedes indicar quién paga, quién recibe avisos y quién accede a informes.",
  assent:
    "Registro de la opinión del propio NNA sobre su tratamiento. Menores de 14 años: se deja constancia de que fue informado y escuchado. Entre 14 y 17: se registra su asentimiento expreso. Si el último registro es un rechazo se muestra un aviso, pero no bloquea la ficha.",
  discharge:
    "Cierra el tratamiento por alta, derivación o abandono. Se prepara un borrador del informe de alta; al emitirlo se firma con tu nombre, RUT y registro profesional, se guarda como PDF, cambia el estado del paciente y se cancelan sus sesiones futuras (avisando por email). Luego puedes registrar a quién se entregó el informe.",
  registerSession:
    "Registra una sesión con el paciente. Solo se puede registrar si el paciente tiene un consentimiento informado vigente. Si tu cuenta de pagos está conectada y el paciente tiene monto por defecto, al guardar se genera el cobro.",
  correctSession:
    "Las sesiones nunca se borran ni se sobrescriben: al corregir se crea una nueva versión y la anterior queda guardada en el historial. También exige un consentimiento vigente.",
  bookingLink:
    "Enlace público para que tus pacientes reserven sesiones por su cuenta. Los horarios ofrecidos salen de tu horario semanal, descontando feriados, bloqueos, sesiones ya agendadas y lo ocupado en tu Google Calendar (si está conectado). Se puede reservar con al menos 24 horas de anticipación y hasta 60 días hacia adelante.",
  publicProfile:
    "Especialidad, presentación y sitio web que ven tus pacientes en tu página pública de reservas, antes de agendar.",
  professionalData:
    "Tu RUT y número de registro profesional. Se usan para firmar los informes de alta (sin RUT no se puede emitir un informe) y no se muestran en tu perfil público.",
  mfa:
    "Agrega un segundo paso al iniciar sesión: además de tu contraseña, un código de 6 dígitos de una app como Google Authenticator o Authy. Protege los datos clínicos aunque alguien conozca tu contraseña.",
  invitation:
    "Genera un código para que otro profesional cree su cuenta en Umbral. Cada código sirve una sola vez y vence a los 7 días.",
  securityHistory:
    "Registro de cada vez que se activó o desactivó la autenticación de dos factores en tu cuenta, con fecha, IP y dispositivo. Si ves un cambio que no hiciste, cambia tu contraseña.",
  googleCalendar:
    "Crea en tu Google Calendar un evento por cada sesión agendada, sin datos clínicos ni el nombre completo del paciente. Además lee solo los horarios ocupados de tu calendario (no títulos ni descripciones) para no ofrecerlos en tu autoagenda. Los cambios que hagas en Google no vuelven a Umbral.",
  paymentAccount:
    "Conecta tu cuenta de Flow para cobrar tus sesiones. El dinero llega directo a tu cuenta; Umbral nunca lo custodia. Con la cuenta conectada, cada sesión registrada de un paciente con monto por defecto genera un cobro y se envía el enlace de pago por email.",
  subscription:
    "Tu suscripción mensual a Umbral. Cada pago suma 30 días a tu fecha de vencimiento; si pagas antes de que venza no pierdes los días que te quedaban.",
  weeklySchedule:
    "Los bloques de horario en que atiendes cada semana y la duración de cada sesión. Con esto se calculan los horarios que se ofrecen en tu link de auto-agenda. Al guardar se reemplaza el horario completo.",
  blockouts:
    "Días, partes del día o rangos de fechas en que no atenderás (vacaciones, trámites, etc.). Tienen prioridad sobre tu horario semanal: esos horarios no se ofrecen en tu auto-agenda.",
} as const;
