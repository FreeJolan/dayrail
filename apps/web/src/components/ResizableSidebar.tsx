import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { fitWidth, moveDivider, readWidth, saveWidth, sidebarBounds, type SidebarSide } from '@/lib/sidebarWidth';

interface Props {
  side: SidebarSide;
  open: boolean;
  className: string;
  label?: string;
  children: ReactNode;
}

type Drag = { pointerId: number; x: number; start: number; width: number };

export function ResizableSidebar({ side, open, className, label, children }: Props) {
  const { t } = useTranslation('shell');
  const id = useId();
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const [preferred, setPreferred] = useState(() => readWidth(side));
  const [drag, setDrag] = useState<Drag | null>(null);
  const bounds = sidebarBounds(side, viewport);
  const savedWidth = fitWidth(preferred ?? bounds.initial, bounds);
  const width = drag?.width ?? savedWidth;

  useEffect(() => {
    const cancel = () => setDrag(null);
    const resize = () => {
      cancel();
      setViewport(window.innerWidth);
    };
    window.addEventListener('blur', cancel);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('blur', cancel);
      window.removeEventListener('resize', resize);
    };
  }, []);
  useEffect(() => { if (!open) setDrag(null); }, [open]);

  function commit(value: number | null) {
    const next = value === null ? null : fitWidth(value, bounds);
    setDrag(null);
    if (next === savedWidth) return;
    setPreferred(next);
    saveWidth(side, next);
  }

  function movedWidth(gesture: Drag, x: number) {
    return fitWidth(moveDivider(side, gesture.start, x - gesture.x), bounds);
  }

  return (
    <div className={className} style={open ? { width } : undefined} data-open={open}>
      <aside id={id} aria-label={label} className="flex h-full flex-col overflow-hidden rounded-[inherit]">
        {children}
      </aside>
      {open && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t(side === 'left' ? 'resize.navigation' : 'resize.backlog')}
          aria-controls={id}
          aria-valuenow={width}
          aria-valuemin={bounds.min}
          aria-valuemax={bounds.max}
          title={t('resize.hint')}
          tabIndex={0}
          className="sidebar-divider"
          data-side={side}
          data-dragging={!!drag}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary || drag) return;
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({ pointerId: event.pointerId, x: event.clientX, start: width, width });
          }}
          onPointerMove={(event) => {
            if (drag?.pointerId !== event.pointerId) return;
            const next = movedWidth(drag, event.clientX);
            if (next !== drag.width) setDrag({ ...drag, width: next });
          }}
          onPointerUp={(event) => {
            if (drag?.pointerId === event.pointerId) commit(movedWidth(drag, event.clientX));
          }}
          onBlur={() => setDrag(null)}
          onLostPointerCapture={() => setDrag(null)}
          onPointerCancel={() => setDrag(null)}
          onDoubleClick={() => commit(null)}
          onKeyDown={(event) => {
            if (drag) {
              if (event.key !== 'Escape') return;
              setDrag(null);
            } else {
              const step = event.shiftKey ? 32 : 8;
              switch (event.key) {
                case 'ArrowLeft': commit(moveDivider(side, width, -step)); break;
                case 'ArrowRight': commit(moveDivider(side, width, step)); break;
                case 'Home': commit(bounds.min); break;
                case 'End': commit(bounds.max); break;
                case 'Enter': commit(null); break;
                default: return;
              }
            }
            event.preventDefault();
            event.stopPropagation();
          }}
        />
      )}
    </div>
  );
}
