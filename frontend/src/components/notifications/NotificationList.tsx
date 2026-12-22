import { BellOff } from 'lucide-react';
import EmptyState from '../ui/EmptyState';
import type { Notification } from '../../types/notification';
import { formatChileDateTime, toChileDayKey } from '../../utils/datetime';

interface NotificationListProps {
  notifications: Notification[];
  isLoading: boolean;
  isError: boolean;
  onOpen: (notification: Notification) => void;
}

// sdd/session-reminders PR 3 (task 7.2): componente presentacional --
// misma separación datos/presentación que PatientForm (PatientsPage arma
// los hooks/mutations, PatientForm solo recibe props). El contenedor es
// NotificationBell.
export default function NotificationList({
  notifications,
  isLoading,
  isError,
  onOpen,
}: NotificationListProps) {
  if (isLoading) {
    return (
      <p className="text-slate-500 text-sm text-center py-6">Cargando notificaciones...</p>
    );
  }

  if (isError) {
    return (
      <p className="text-red-600 dark:text-red-400 text-sm text-center py-6">
        No se pudieron cargar las notificaciones.
      </p>
    );
  }

  if (notifications.length === 0) {
    return (
      <EmptyState icon={<BellOff size={22} />} message="No tienes notificaciones." />
    );
  }

  // El backend ya devuelve el historial completo sin paginar (mismo criterio
  // que PatientsService.findAll) -- acá solo se agrupa visualmente por día
  // (Hoy / Anteriores) para que el dropdown, agrandado, siga siendo legible
  // en vez de una lista plana larga.
  const todayKey = toChileDayKey(new Date().toISOString());
  const todays = notifications.filter((n) => toChileDayKey(n.createdAt) === todayKey);
  const older = notifications.filter((n) => toChileDayKey(n.createdAt) !== todayKey);

  const renderItem = (notification: Notification) => {
    const isUnread = !notification.readAt;
    return (
      <li key={notification.id}>
        <button
          type="button"
          onClick={() => onOpen(notification)}
          className={`w-full text-left px-4 py-3 flex flex-col gap-1 transition-colors ${
            isUnread ? 'bg-sage-50 hover:bg-sage-100' : 'bg-surface hover:bg-cream-50'
          }`}
          aria-label={notification.title}
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className={`text-sm truncate ${
                isUnread ? 'font-semibold text-slate-900' : 'font-medium text-slate-600'
              }`}
            >
              {notification.title}
            </p>
            {isUnread && (
              <span
                className="shrink-0 w-2 h-2 rounded-full bg-sage-600"
                aria-hidden="true"
              />
            )}
          </div>
          <p className="text-xs text-slate-500 line-clamp-2">{notification.body}</p>
          <p className="text-[11px] text-slate-500">
            {formatChileDateTime(notification.createdAt, { hour24: true })}
          </p>
        </button>
      </li>
    );
  };

  return (
    <div className="max-h-128 overflow-auto">
      {todays.length > 0 && (
        <>
          <p className="px-4 pt-3 pb-1 text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Hoy
          </p>
          <ul className="divide-y divide-slate-100" role="list">
            {todays.map(renderItem)}
          </ul>
        </>
      )}
      {older.length > 0 && (
        <>
          <p className="px-4 pt-3 pb-1 text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Anteriores
          </p>
          <ul className="divide-y divide-slate-100" role="list">
            {older.map(renderItem)}
          </ul>
        </>
      )}
    </div>
  );
}
