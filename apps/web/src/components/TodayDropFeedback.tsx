import { useEffect, useRef, useState } from 'react';
import { useDndMonitor } from '@dnd-kit/core';
import { useTranslation } from 'react-i18next';
import { Undo2, X } from 'lucide-react';
import { appendToToday, type TodayDrop } from '@/lib/todayDrop';

export function TodayDropFeedback() {
  const { t } = useTranslation('today');
  const [notice, setNotice] = useState<TodayDrop | 'invalid' | 'failed' | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => {
      window.clearTimeout(timer);
      if (typeof notice === 'object') void notice.close();
    };
  }, [notice]);

  useDndMonitor({
    onDragEnd({ active, over }) {
      const target = over?.data.current;
      if (active.data.current?.source !== 'backlog' || target?.type !== 'today') return;
      void appendToToday(String(active.id), target.date, target.railId).then((move) => {
        if (!mounted.current) void move?.close();
        else setNotice(move ?? 'invalid');
      }).catch(() => setNotice('failed'));
    },
  });

  if (!notice) return null;
  const move = typeof notice === 'object' ? notice : null;
  return (
    <div role="status" className="fixed left-1/2 top-5 z-50 flex max-w-[85vw] -translate-x-1/2 items-center gap-3 rounded-md bg-ink-primary py-2 pl-4 pr-2 text-sm text-surface-0 shadow-lg">
      <span className="truncate">{move
        ? t('drop.scheduled', { name: move.name })
        : t(notice === 'failed' ? 'drop.failed' : 'drop.invalid')}</span>
      {move && (
        <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-1 hover:bg-surface-0/15"
          onClick={async () => {
            const restored = await move.undo();
            setNotice(restored ? null : 'invalid');
          }}>
          <Undo2 size={14} />{t('toast.undo')}
        </button>
      )}
      <button type="button" aria-label={t('toast.close')} className="rounded-sm p-1 hover:bg-surface-0/15" onClick={() => setNotice(null)}>
        <X size={15} />
      </button>
    </div>
  );
}
