import { CircleHelp } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

interface HelpTipProps {
  /** Nombre de la opción que se explica; arma el aria-label del botón. */
  label: string;
  /** Qué es la opción y qué se hace con ella. */
  children: ReactNode;
  className?: string;
}

const POPOVER_WIDTH = 288;
const VIEWPORT_MARGIN = 8;
const GAP = 6;

interface Position {
  top: number;
  left: number;
  /** undefined mientras el globo todavía no se midió. */
  maxHeight: number | undefined;
}

/**
 * Ícono "?" con una ayuda contextual. Se abre al pasar el mouse, al recibir
 * el foco o al tocarlo (pantallas táctiles); un clic lo deja fijo hasta otro
 * clic, un clic afuera o Escape. El globo se monta en un portal con posición
 * fija para que no lo recorten los contenedores con scroll de los modales.
 */
export default function HelpTip({ label, children, className = "" }: HelpTipProps) {
  const tooltipId = `${useId()}-help`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const open = hovered || pinned;

  const close = useCallback(() => {
    setHovered(false);
    setPinned(false);
  }, []);

  const measure = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
    const centered = rect.left + rect.width / 2 - width / 2;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(centered, window.innerWidth - width - VIEWPORT_MARGIN),
    );
    setPosition({ top: rect.bottom + GAP, left, maxHeight: undefined });
  }, []);

  // Tras montar el globo (abajo del ícono) se mide su alto: si no cabe abajo
  // y hay más espacio arriba, se abre hacia arriba; y si tampoco cabe entero,
  // se limita el alto y el texto se desplaza dentro del globo.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const popover = popoverRef.current;
    if (!position || !button || !popover || position.maxHeight !== undefined) return;
    const rect = button.getBoundingClientRect();
    const height = popover.offsetHeight;
    const spaceBelow = window.innerHeight - rect.bottom - GAP - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - GAP - VIEWPORT_MARGIN;
    const above = height > spaceBelow && spaceAbove > spaceBelow;
    const maxHeight = Math.max(above ? spaceAbove : spaceBelow, 0);
    const top = above ? Math.max(VIEWPORT_MARGIN, rect.top - GAP - Math.min(height, maxHeight)) : position.top;
    setPosition({ ...position, top, maxHeight });
  }, [position]);

  useEffect(() => {
    if (!open) return;
    measure();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      close();
    };
    // Con scroll o resize se vuelve a medir. No se cierra: el navegador hace
    // scroll para mostrar un ícono que recibe el foco o un clic, y ese evento
    // llega después de abrir el globo.
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, measure, close]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    // Escape cierra solo la ayuda, no el modal que la contiene.
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      close();
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Ayuda: ${label}`}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={(e) => {
          // Dentro de un <label> el clic no debe activar el control asociado.
          e.preventDefault();
          e.stopPropagation();
          // Primer clic: fija la ayuda (aunque ya la abriera el hover o el
          // foco). Segundo clic: la cierra del todo.
          if (pinned) close();
          else setPinned(true);
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onKeyDown={onKeyDown}
        className={`inline-flex items-center justify-center align-middle rounded-full text-slate-400 hover:text-sage-600 dark:hover:text-sage-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sage-400 ${className}`}
      >
        <CircleHelp size={14} aria-hidden="true" />
      </button>
      {open &&
        position &&
        createPortal(
          <div
            ref={popoverRef}
            id={tooltipId}
            role="tooltip"
            style={{
              top: position.top,
              left: position.left,
              width: Math.min(POPOVER_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2),
              maxHeight: position.maxHeight,
              // Oculto hasta medirlo, para que no parpadee abajo antes de subir.
              visibility: position.maxHeight === undefined ? "hidden" : undefined,
              overflowY: "auto",
            }}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            className="fixed z-[70] rounded-lg border border-slate-200 bg-surface px-3 py-2 text-xs font-normal normal-case leading-relaxed tracking-normal text-slate-700 shadow-lg text-left"
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
