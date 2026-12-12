/**
 * Every split-by-item bill in a group, from your side: the ones waiting for you to
 * confirm, the ones you've confirmed, the closed ones, or all of them.
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ListChecks } from 'lucide-react';
import type { Api, SheetData } from '../api.ts';
import { usd } from '../money.ts';
import type { Group, SheetRef } from '../model.ts';
import { confirmedCount, sheetTotals } from '../sheet.ts';

export type Tab = 'todo' | 'confirmed' | 'closed' | 'all';
type Mine = 'todo' | 'confirmed' | 'out' | 'closed' | 'not-on' | 'gone';

export interface Row {
  group: Group;
  ref: SheetRef;
  data: SheetData | null;
  mine: Mine;
}

/** Where you stand on one bill. */
export function myState(ref: SheetRef, data: SheetData | null, me: string): Mine {
  if (!data) return 'gone';
  if (data.sheet.status !== 'open') return 'closed';
  const personId = ref.people.find((p) => p.memberId === me)?.personId;
  const p = data.people.find((x) => x.id === personId);
  if (!p) return 'not-on';
  if (p.out_of_bill) return 'out';
  return p.responded_at ? 'confirmed' : 'todo';
}

const inTab = (tab: Tab, mine: Mine) =>
  tab === 'all' || (tab === 'todo' && mine === 'todo') || (tab === 'confirmed' && (mine === 'confirmed' || mine === 'out')) || (tab === 'closed' && mine === 'closed');

const LABEL: Record<Mine, string> = {
  todo: 'You haven’t confirmed',
  confirmed: 'You confirmed',
  out: 'You’re not part of it',
  closed: 'Closed',
  'not-on': 'You’re not on it',
  gone: 'Couldn’t load (deleted?)',
};

/** Every bill in these groups with where you stand on it, newest first. */
export function useBills(api: Api | null, groups: Group[]): Row[] | null {
  const key = groups.map((g) => `${g.id}:${g.me}:${(g.sheets ?? []).map((sh) => `${sh.id}${sh.expenseId ? '+' : ''}`).join(',')}`).join('|');
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    if (!api) return;
    let live = true;
    const all = groups.flatMap((group) => (group.sheets ?? []).map((ref) => ({ group, ref })));
    void Promise.all(
      all.map(async ({ group, ref }) => {
        const data = await api.sheet(ref.ownerToken).catch(() => null);
        return { group, ref, data, mine: myState(ref, data, group.me) };
      }),
    ).then((r) => live && setRows(r.sort((a, b) => b.ref.createdAt - a.ref.createdAt)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key]);
  return rows;
}

export const billCount = (rows: Row[] | null, t: Tab) => (rows ?? []).filter((r) => inTab(t, r.mine)).length;

/** The bills in one tab. */
export function BillsList({ rows, tab, showGroup = false }: { rows: Row[] | null; tab: Tab; showGroup?: boolean }) {
  const shown = (rows ?? []).filter((r) => inTab(tab, r.mine));
  if (!rows) return <p className="muted">Loading bills…</p>;
  if (!rows.length) return <p className="muted">No split-by-item bills yet.</p>;
  if (!shown.length) return <p className="muted">{tab === 'todo' ? 'Nothing waiting for you. 🎉' : 'Nothing here.'}</p>;
  return (
    <ul className="list">
      {shown.map(({ group, ref, data, mine }) => {
        const totals = data ? sheetTotals(data) : null;
        const personId = ref.people.find((p) => p.memberId === group.me)?.personId;
        const myTotal = personId && totals ? totals.totals.get(personId)?.total ?? 0 : null;
        return (
          <li key={ref.id}>
            <a className="list-row as-button" href={`#/g/${group.id}/sheet/${ref.id}`}>
              <span className="cat" aria-hidden="true"><ListChecks size={18} /></span>
              <span className="row-main">
                <span className="row-title">{ref.title}</span>
                <span className="row-sub">
                  {showGroup ? `${group.name} · ` : ''}
                  {LABEL[mine]}
                  {data && mine !== 'closed' ? ` · ${confirmedCount(data)} of ${data.people.length} confirmed` : ''}
                  {` · ${ref.date}`}
                </span>
              </span>
              <span className="row-end">
                {totals && <span className="num">{usd(totals.total)}</span>}
                {myTotal !== null && mine !== 'out' && mine !== 'not-on' && <span className="row-sub">yours {usd(myTotal)}</span>}
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function BillsView({ api, group }: { api: Api; group: Group }) {
  const rows = useBills(api, [group]);
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab: Tab = picked ?? (rows?.some((r) => r.mine === 'todo') ? 'todo' : 'all');
  const tabs: [Tab, string][] = [['todo', 'To confirm'], ['confirmed', 'Waiting on others'], ['closed', 'Closed'], ['all', 'All']];
  return (
    <main className="page">
      <header className="topbar">
        <a className="back" href={`#/g/${group.id}`}><ChevronLeft size={22} /> {group.name}</a>
      </header>
      <h1>Bills</h1>
      <div className="tabs" role="tablist">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`pill small${tab === t ? ' primary' : ''}`} onClick={() => setPicked(t)}>
            {label}{rows ? ` ${billCount(rows, t)}` : ''}
          </button>
        ))}
      </div>
      <BillsList rows={rows} tab={tab} />
    </main>
  );
}
