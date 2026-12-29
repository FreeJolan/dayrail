import { clsx } from 'clsx';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { lineDisplayName } from '@/i18n/lineName';
import type { SampleCycle } from '@/data/sampleCycle';
import { RAIL_COLOR_HEX } from './railColors';

// ERD §5.3 D5. Project progress below the Cycle toolbar.
// Shows the Top-3 Line progress bars: <LineName> N/M. Numbers derived
// live from scheduled slots + done counts. Mono to match Template
// Editor's strip grammar (E5 sibling). Bars link into Tasks filtered
// to that Line so Planner mode stays one click from the backlog.

interface Props {
  cycle: SampleCycle;
}

export function CycleSummaryStrip({ cycle }: Props) {
  const { t } = useTranslation('cycle');
  return (
    <div className="flex min-h-9 items-center gap-4 border-b border-hairline/40 bg-surface-0 py-1.5">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {t('grid.projects')}
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-4">
        {cycle.topLines.length > 0 ? (
          cycle.topLines.map((line) => (
            <LineBar
              key={line.id}
              id={line.id}
              name={lineDisplayName(line)}
              done={line.done}
              planned={line.planned}
              color={RAIL_COLOR_HEX[line.color]}
            />
          ))
        ) : (
          <span className="text-xs text-ink-tertiary">
            {t('summary.empty')}
          </span>
        )}
      </div>
    </div>
  );
}

function LineBar({
  id,
  name,
  done,
  planned,
  color,
}: {
  id: string;
  name: string;
  done: number;
  planned: number;
  color: string;
}) {
  const { t } = useTranslation('cycle');
  const pct = planned > 0 ? Math.round((done / planned) * 100) : 0;
  return (
    <Link
      to={`/tasks/line/${id}`}
      className="group flex min-w-0 flex-1 items-center gap-3 rounded-sm px-1 -mx-1 transition hover:bg-surface-2"
      title={t('summary.viewInTasks', { name })}
    >
      <span className="max-w-[52%] truncate text-xs text-ink-secondary group-hover:text-ink-primary">
        {name}
      </span>
      <div
        className={clsx(
          'relative h-1 flex-1 overflow-hidden bg-surface-2',
        )}
      >
        <span
          aria-hidden
          className="absolute inset-y-0 left-0"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
      <span className="font-mono text-xs tabular-nums text-ink-secondary whitespace-nowrap">
        {done}
        <span className="text-ink-tertiary">/{planned}</span>
      </span>
    </Link>
  );
}
