// The figures of 1 drive on the dashboard (the screen texts of the R1-24 test cases): the empty
// state, the error state, or the figure row and the 6 tables. No client directive: the server page
// and DashboardLive render it.
import { ConsoleTable, EmptyState, FigureRow, formatNumber, Notice } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { StatisticCount, StatisticsBody } from '../../lib/admin-api.server';
import {
  calculatedText,
  figuresOf,
  staleText,
  valueLabel,
  type Dimension,
} from '../../lib/dashboard-view';
import { TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

export type DashboardState =
  { kind: 'no-drives' } | { kind: 'error' } | { kind: 'figures'; stats: StatisticsBody };

interface TableSpec {
  caption: string;
  label: string;
  dimension: Dimension;
  list: (stats: StatisticsBody) => readonly StatisticCount[];
}

const TABLES: readonly TableSpec[] = [
  { caption: 'Applications by stage', label: 'Stage', dimension: 'other', list: (s) => s.byStage },
  { caption: 'Applications by state', label: 'State', dimension: 'state', list: (s) => s.byState },
  {
    caption: 'Applications by category',
    label: 'Category',
    dimension: 'other',
    list: (s) => s.byCategory,
  },
  {
    caption: 'Applications by gender',
    label: 'Gender',
    dimension: 'other',
    list: (s) => s.byGender,
  },
  {
    caption: 'Applications by district',
    label: 'District',
    dimension: 'district',
    list: (s) => s.byDistrict,
  },
  { caption: 'Applications by post', label: 'Post', dimension: 'other', list: (s) => s.byPost },
];

const NO_APPLICATIONS = 'No applications';

// A value of the statistics: a Bengali value has lang="bn" (owner answer 9).
function valueCell(dimension: TableSpec['dimension'], { value, name }: StatisticCount): ReactNode {
  const label = valueLabel(dimension, value, name);
  return langOf(label) === 'bn' ? <span lang="bn">{label}</span> : label;
}

// The part of all applications as a bar. The number is the value: the bar is only for the eye. The
// width is an attribute of SVG, not a `style` attribute, which the CSP refuses.
function ShareBar({ count, total }: { count: number; total: number }): ReactElement | null {
  if (total === 0) return null;
  const share = Math.min(100, Math.round((count / total) * 100));
  return (
    <svg
      className="rb-console-share"
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <rect width={share} height="4" />
    </svg>
  );
}

function rowsOf(spec: TableSpec, stats: StatisticsBody): Record<string, ReactNode>[] {
  const list = spec.list(stats);
  if (list.length === 0) return [{ value: NO_APPLICATIONS, count: formatNumber(0) }];
  return list.map((item) => ({
    value: valueCell(spec.dimension, item),
    count: (
      <>
        {formatNumber(item.count)}
        <ShareBar count={item.count} total={stats.applications} />
      </>
    ),
  }));
}

export function DashboardFigures({
  state,
  now,
}: {
  state: DashboardState;
  now: string;
}): ReactElement {
  if (state.kind === 'no-drives') return <p>{TEXT.noReadyDrive}</p>;
  if (state.kind === 'error') return <Notice tone="danger">{TEXT.figuresError}</Notice>;
  const { stats } = state;
  if (stats.calculatedAt === null) {
    return <EmptyState title={TEXT.emptyTitle} body={TEXT.emptyBody} />;
  }
  const stale = staleText(stats.calculatedAt, new Date(now));
  return (
    <>
      {stale === undefined ? null : <Notice tone="warning">{stale}</Notice>}
      <FigureRow items={figuresOf(stats)} />
      <p className="rb-console-note">{calculatedText(stats.calculatedAt)}</p>
      <div className="rb-console-board">
        {TABLES.map((spec) => (
          <ConsoleTable
            cards={false}
            key={spec.caption}
            caption={spec.caption}
            columns={[
              { key: 'value', label: spec.label },
              { key: 'count', label: 'Applications', numeric: true },
            ]}
            rows={rowsOf(spec, stats)}
          />
        ))}
      </div>
    </>
  );
}
