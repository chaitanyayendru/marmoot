import { useMemo, useState, type Dispatch } from 'react';
import { Monitor, Moon, Plus, Settings, Sun } from 'lucide-react';
import { go } from '../App.tsx';
import { usd } from '../money.ts';
import { balanceHistory, groupNets, type Action, type State, type Theme } from '../model.ts';
import { sampleGroup } from '../sample.ts';
import { BalanceChart } from './Chart.tsx';
import { useAccount } from '../account.tsx';
import { Notice, NotSaving, Sheet, Signed } from './bits.tsx';
import { AccountSection, SignInButton } from './Sharing.tsx';
import { BillsList, billCount, useBills, type Tab } from './BillsView.tsx';
import { api } from '../apiClient.ts';

export function Home({ state, dispatch, saved }: { state: State; dispatch: Dispatch<Action>; saved: boolean }) {
  const [settings, setSettings] = useState(false);
  const account = useAccount();
  const withBills = state.groups.filter((g) => (g.sheets ?? []).length);
  const bills = useBills(withBills.length ? api : null, withBills);
  const [billTab, setBillTab] = useState<Tab | null>(null);
  const tab: Tab = billTab ?? (bills?.some((r) => r.mine === 'todo') ? 'todo' : 'all');
  const rows = useMemo(
    () => state.groups.map((g) => ({ g, mine: groupNets(g).get(g.me) ?? 0, people: g.members.length })),
    [state.groups],
  );
  const total = rows.reduce((s, r) => s + r.mine, 0);
  const history = useMemo(() => {
    const all = state.groups.flatMap((g) => balanceHistory(g).map((p, i, arr) => ({ date: p.date, delta: p.value - (i ? arr[i - 1]!.value : 0) })));
    all.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    let v = 0;
    return all.map((p) => ({ date: p.date, value: (v += p.delta) }));
  }, [state.groups]);

  function trySample() {
    const g = sampleGroup();
    dispatch({ type: 'createGroup', group: g });
    go(`/g/${g.id}`);
  }

  return (
    <main className="page home-page">
      <header className="topbar">
        <span className="brand">Marmoot</span>
        <button className="icon-btn" onClick={() => setSettings(true)} aria-label="Settings">
          <Settings size={22} strokeWidth={1.75} />
        </button>
      </header>

      {!saved && <NotSaving />}
      {account.message && (
        <div className="notice-row">
          <Notice tone="warn">{account.message}</Notice>
          <button className="link" onClick={account.dismiss}>Dismiss</button>
        </div>
      )}
      {account.moving && <Notice>Moving your groups to your account…</Notice>}

      {state.groups.length > 0 ? (
        <section className="hero" aria-label="Your balance">
          <p className="hero-amount num">{usd(Math.abs(total))}</p>
          <p className={`hero-sub ${total > 0 ? 'up' : total < 0 ? 'down' : 'flat'}`}>
            {total > 0 ? 'You’re owed, across all groups' : total < 0 ? 'You owe, across all groups' : 'You’re all settled up'}
          </p>
          <BalanceChart points={history} label="Your balance over time" />
        </section>
      ) : (
        <section className="empty">
          <h1>Split the bills you share</h1>
          <p className="muted">Groceries, rent, utilities, trips and game nights. Marmoot keeps the running balance and works out the fewest payments to settle up.</p>
        </section>
      )}

      <div className="columns">
      <div className="col">
      <section aria-label="Groups">
        <div className="section-head">
          <h2>Groups</h2>
          <button className="pill small" onClick={() => go('/new')}>
            <Plus size={16} /> New group
          </button>
        </div>
        {rows.length === 0 ? (
          <div className="empty-actions">
            <button className="pill primary wide" onClick={() => go('/new')}>Create a group</button>
            <button className="pill wide" onClick={trySample}>Look around a sample flat first</button>
          </div>
        ) : (
          <ul className="list">
            {rows.map(({ g, mine, people }) => (
              <li key={g.id}>
                <a className="list-row" href={`#/g/${g.id}`}>
                  <span className="row-main">
                    <span className="row-title">{g.name}</span>
                    <span className="row-sub">
                      {people} people{g.shared ? ', shared' : ''}
                      {g.due.length ? `, ${g.due.length} bill${g.due.length > 1 ? 's' : ''} to enter` : ''}
                      {account.requests[g.id] ? `, ${account.requests[g.id]} asking to join` : ''}
                    </span>
                  </span>
                  <span className="row-end">
                    <Signed cents={mine} />
                    <span className="row-sub">{mine > 0 ? 'owed to you' : mine < 0 ? 'you owe' : 'settled'}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {account.available && account.ready && !account.session && rows.some(({ g }) => !g.sample) && (
        <section className="stack tight nudge" aria-label="Share with roommates">
          <h2>Share with your roommates</h2>
          <p className="fine">Sign in and your groups move to your account. Roommates join with a link and see the same balances on their phones.</p>
          <SignInButton />
        </section>
      )}
      </div>
      <div className="col">
      {withBills.length > 0 && (
        <section aria-label="Bills">
          <div className="section-head">
            <h2>Bills</h2>
          </div>
          <div className="tabs" role="tablist" aria-label="Bills">
            {([['todo', 'To confirm'], ['confirmed', 'Waiting on others'], ['closed', 'Closed'], ['all', 'All']] as const).map(([t, label]) => (
              <button key={t} role="tab" aria-selected={tab === t} className={`pill small${tab === t ? ' primary' : ''}`} onClick={() => setBillTab(t)}>
                {label}{bills ? ` ${billCount(bills, t)}` : ''}
              </button>
            ))}
          </div>
          <BillsList rows={bills} tab={tab} showGroup />
        </section>
      )}

      </div>
      </div>

      {settings && (
        <Sheet title="Settings" onClose={() => setSettings(false)}>
          <fieldset className="segmented" aria-label="Appearance">
            <legend>Appearance</legend>
            {([
              ['system', 'Match phone', Monitor],
              ['light', 'Light', Sun],
              ['dark', 'Dark', Moon],
            ] as [Theme, string, typeof Sun][]).map(([value, label, Icon]) => (
              <label key={value} className={state.theme === value ? 'on' : undefined}>
                <input type="radio" name="theme" checked={state.theme === value} onChange={() => dispatch({ type: 'setTheme', theme: value })} />
                <Icon size={16} /> {label}
              </label>
            ))}
          </fieldset>
          <AccountSection />
          <GeminiKeyField value={state.geminiKey ?? ''} onSave={(key) => dispatch({ type: 'setGeminiKey', key })} />
          {!account.session && <p className="fine">Until you sign in, your groups are stored only on this device.</p>}
        </Sheet>
      )}
    </main>
  );
}

/** The owner's Gemini key for reading receipts, kept on this device only. */
function GeminiKeyField({ value, onSave }: { value: string; onSave: (key: string) => void }) {
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="field"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(draft);
        setDraft('');
        setSaved(true);
      }}
    >
      <span>Gemini API key, for scanning receipts</span>
      <div className="add-row">
        <input type="password" autoComplete="off" value={draft} onChange={(e) => { setDraft(e.target.value); setSaved(false); }} placeholder={value ? 'Saved. Paste a new one to replace it.' : 'Paste your key'} />
        <button className="pill" disabled={!draft.trim()}>Save</button>
      </div>
      <span className="fine">
        {saved ? 'Saved on this device. ' : ''}Free from aistudio.google.com/apikey. It stays on this phone; Marmoot's server never sees it.
        {value && !saved && (
          <> <button type="button" className="link" onClick={() => onSave('')}>Remove it</button></>
        )}
      </span>
    </form>
  );
}
