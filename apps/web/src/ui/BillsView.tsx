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
import { Notice } from './bits.tsx';

type Tab = 'todo' | 'confirmed' | 'closed' | 'all';
type Mine = 'todo' | 'confirmed' | 'out' | 'closed' | 'not-on' | 'gone';

interface Row {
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

export function BillsView({ api, group }: { api: Api; group: Group }) {
  const sheets = useMemo(() => [...(group.sheets ?? [])].sort((a, b) => b.createdAt - a.createdAt), [group.sheets]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all(
      sheets.map(async (ref) => {
        const data = await api.sheet(ref.ownerToken).catch(() => null);
        return { ref, data, mine: myState(ref, data, group.me) };
      }),
    ).then((r) => {
      if (!live) return;
      setRows(r);
      setTab((t) => t ?? (r.some((x) => x.mine === 'todo') ? 'todo' : 'all'));
    });
    return () => {
      live = false;
    };
  }, [api, sheets, group.me]);

  const count = (t: Tab) => (rows ?? []).filter((r) => inTab(t, r.mine)).length;
  const shown = (rows ?? []).filter((r) => inTab(tab ?? 'all', r.mine));
  const tabs: [Tab, string][] = [['todo', 'To confirm'], ['confirmed', 'Confirmed'], ['closed', 'Closed'], ['all', 'All']];

  return (
    <main className="page">
      <header className="topbar">
        <a className="back" href={`#/g/${group.id}`}><ChevronLeft size={22} /> {group.name}</a>
      </header>
      <h1>Bills</h1>
      <div className="tabs" role="tablist">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`pill small${tab === t ? ' primary' : ''}`} onClick={() => setTab(t)}>
            {label}{rows ? ` ${count(t)}` : ''}
          </button>
        ))}
      </div>
      {!rows && <p className="muted">Loading bills…</p>}
      {rows && !sheets.length && <Notice>No split-by-item bills in {group.name} yet.</Notice>}
      {rows && sheets.length > 0 && !shown.length && (
        <p className="muted">{tab === 'todo' ? 'Nothing waiting for you. 🎉' : 'Nothing here.'}</p>
      )}
      <ul className="list">
        {shown.map(({ ref, data, mine }) => {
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
    </main>
  );
}
