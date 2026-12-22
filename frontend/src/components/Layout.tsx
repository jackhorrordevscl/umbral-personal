import { useEffect, useRef, useState } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router';
import {
  LayoutDashboard, Users, ClipboardList, CalendarDays,
  LogOut, ShieldCheck, UserCog, Menu, X, FolderOpen, CreditCard
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import NotificationBell from './notifications/NotificationBell';
import SubscriptionBanner from './subscription/SubscriptionBanner';
import SubscriptionNavLink from './subscription/SubscriptionNavLink';
import ThemeToggle from './ui/ThemeToggle';

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  // #356: el aside cerrado queda inert; si el foco estaba dentro caería al body,
  // así que se devuelve al botón que abrió el menú.
  const closeSidebar = () => {
    setSidebarOpen(false);
    openButtonRef.current?.focus();
  };
  // #298: en móvil el aside cerrado está fuera de pantalla pero seguía
  // siendo tabulable; en escritorio (lg) siempre es visible.
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const asideHidden = !isDesktop && !sidebarOpen;

  useEffect(() => {
    if (!sidebarOpen || isDesktop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setSidebarOpen(false);
      openButtonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen, isDesktop]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  // sdd/online-payment-integration PR 3 (design.md "nav order"): Dashboard,
  // Pacientes, Consultas, Calendario, Repositorio, Pagos, Perfil, Seguridad
  // -- flujo clínico primero, Calendario adyacente a Consultas porque lee
  // las mismas filas, Pagos junto a Repositorio, config de cuenta al final.
  const navLinks = [
    { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { to: '/patients', icon: Users, label: 'Pacientes' },
    { to: '/consultations', icon: ClipboardList, label: 'Consultas' },
    { to: '/calendar', icon: CalendarDays, label: 'Calendario' },
    { to: '/archivos', icon: FolderOpen, label: 'Repositorio' },
    { to: '/payments', icon: CreditCard, label: 'Pagos' },
    { to: '/profile', icon: UserCog, label: 'Perfil' },
    { to: '/security', icon: ShieldCheck, label: 'Seguridad' },
  ];

  return (
    <div className="flex h-dvh bg-cream-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-sm focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-sage-700 dark:focus:text-sage-300 focus:outline-hidden focus:ring-2 focus:ring-sage-400"
      >
        Saltar al contenido
      </a>
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-20 lg:hidden"
          onClick={closeSidebar}
        />
      )}
      <aside
        inert={asideHidden}
        aria-hidden={asideHidden || undefined}
        className={`
        fixed lg:static inset-y-0 left-0 z-30
        w-64 bg-ink flex flex-col
        transform transition-transform duration-300
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
        lg:translate-x-0
      `}
      >
        <div className="px-6 py-8 short:py-3 border-b border-ink-hover flex items-center justify-between">
          <div className="flex-1 flex justify-center">
            <img src="/logo.svg" alt="Umbral — Registro Clínico Electrónico" className="h-[83px] short:h-12 w-auto" />
          </div>
          <button
            onClick={closeSidebar}
            aria-label="Cerrar menú"
            className="lg:hidden text-slate-400 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>
        {/* min-h-0 + overflow-y-auto: sin esto, un hijo flex no se encoge
            por debajo de su contenido -- con 8 links (tras sumar Pagos y
            Repositorio) el nav empujaba el footer de email/logout fuera de
            la caja del aside, dejando ver el bg-cream-100 del fondo detrás. */}
        <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-6 short:py-3 space-y-1">
          {navLinks.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              onClick={closeSidebar}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'active' : ''}`
              }
            >
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
          <SubscriptionNavLink onClick={closeSidebar} />
        </nav>
        <div className="px-3 py-4 short:py-2 border-t border-ink-hover">
          <div className="px-4 py-2 mb-2 short:py-1 short:mb-1">
            <p className="text-white text-sm font-medium truncate">{user?.email}</p>
          </div>
          <ThemeToggle variant="sidebar" />
          <button
            onClick={handleLogout}
            className="sidebar-link w-full text-left text-red-400 hover:text-red-300 hover:bg-red-950"
          >
            <LogOut size={18} />
            Cerrar sesión
          </button>
        </div>
      </aside>
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-surface border-b border-slate-100 px-4 py-3 flex items-center gap-3">
          <button
            ref={openButtonRef}
            onClick={() => setSidebarOpen(true)}
            aria-label="Abrir menú"
            aria-expanded={sidebarOpen}
            className="lg:hidden text-slate-600 hover:text-slate-900"
          >
            <Menu size={22} />
          </button>
          <img src="/favicon.svg" alt="Umbral" className="lg:hidden h-9 w-9 rounded-full dark:ring-1 dark:ring-slate-600" />
          <div className="flex-1" />
          <NotificationBell />
        </header>
        <SubscriptionBanner />
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto focus:outline-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  );
}