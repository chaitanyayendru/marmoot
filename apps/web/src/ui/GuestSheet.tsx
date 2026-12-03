import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { Api } from '../api.ts';
import { usd } from '../money.ts';
import { payerOf, responseStatus, sheetTotals } from '../sheet.ts';
import { Notice } from './bits.tsx';
import { useSheet, withChoice } from './useSheet.ts';

const first = (name: string) => name.split(/\s+/)[0] ?? name;

/**
 * What someone sees when they open their link: the bill, a switch per item, and
 * their running total. No account, no install. Their changes show on the owner's
 * sheet within a few seconds.
 */
export function GuestSheet({ api, token, preview = false }: { api: Api; token: string; preview?: boolean }) {
  const { data, error, busy, change } = useSheet(api, token, 5000);
  const [viewed, setViewed] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    // The owner looking at someone's page doesn't count as that person opening it.
    if (!viewed && !preview) {
      setViewed(true);
      void api.markViewed(token).catch(() => {});
    }
  }, [api, token, viewed, preview]);

  const totals = useMemo(() => (data ? sheetTotals(data) : null), [data]);
  if (!data || !totals) {
    return (
      <main className="page">
        <header className="topbar"><span className="brand">Marmoot</span></header>
        {error ? <Notice tone="warn">{error}</Notice> : <p className="muted">Opening the bill…</p>}
      </main>
    );
  }

  const me = data.people.find((p) => p.id === data.me.id)!;
  const owner = data.people.find((p) => p.is_owner)!;
  const payer = payerOf(data);
  const iPaid = payer.id === me.id;
  const open = data.sheet.status === 'open';
  const mine = totals.totals.get(me.id) ?? { items: 0, extras: 0, total: 0 };
  const inFor = (item: string) => !me.out_of_bill && !!totals.cells.get(item)?.has(me.id) && !totals.unclaimed.includes(item);
  const whoIn = (item: string) =>
    data.people.filter((p) => totals.cells.get(item)?.has(p.id) && !totals.unclaimed.includes(item)).map((p) => (p.id === me.id ? 'you' : first(p.name)));
  const isOwner = data.me.is_owner;
  const confirmed = !!me.responded_at && !me.out_of_bill;
  const asking = open && !isOwner && !me.out_of_bill;
  const frozen = !open || preview;

  async function confirm() {
    if (confirming || preview) return;
    setConfirming(true);
    const now = new Date().toISOString();
    await change((d) => ({ ...d, people: d.people.map((p) => (p.id === me.id ? { ...p, responded_at: p.responded_at ?? now } : p)) }), () => api.markDone(token));
    setConfirming(false);
  }

  return (
    <main className={`page${asking ? ' with-bar' : ''}`}>
      <header className="topbar"><span className="brand">Marmoot</span></header>
      {preview && <Notice>Preview of {first(me.name)}’s page, as they see it. Nothing you tap here is saved.</Notice>}

      {!isOwner && <p className="hello">Hi {first(me.name)}</p>}
      <section className="hero">
        <h1 className="hero-title">{isOwner ? 'Your bill' : `${first(owner.name)}'s bill`}: {data.sheet.title}</h1>
        <p className="hero-amount num">{usd(mine.total)}</p>
        <p className="hero-sub muted">
          {me.out_of_bill ? 'You said you weren’t part of this bill' : `Your share of ${usd(totals.total)}`}
          {open ? '' : ', final'}
          {payer.id !== owner.id ? `. ${iPaid ? 'You' : first(payer.name)} paid.` : ''}
        </p>
      </section>

      {data.sheet.note && (
        <blockquote className="note">
          <p>{data.sheet.note}</p>
          <footer className="fine">{first(owner.name)}</footer>
        </blockquote>
      )}

      {error && <Notice tone="warn">{error}</Notice>}

      {open ? (
        asking && !confirmed ? (
          <ol className="steps">
            <li>{data.sheet.default_in ? 'Everything starts ticked. Untick anything you weren’t part of.' : 'Tick everything you were part of.'}</li>
            <li>Tap <b>Confirm</b> at the bottom.</li>
          </ol>
        ) : (
          <p className="muted">Tax and tip follow what you keep.</p>
        )
      ) : (
        <Notice>{first(owner.name)} closed this bill. These amounts are final and are in your group’s balances.</Notice>
      )}

      <ul className="list choose">
        {data.items.map((it) => {
          const on = inFor(it.id);
          const share = totals.cells.get(it.id)?.get(me.id);
          const people = whoIn(it.id);
          return (
            <li key={it.id}>
              <label className={`list-row choice ${on ? 'on' : ''}`}>
                <input
                  type="checkbox"
                  className="switch"
                  checked={on}
                  disabled={frozen}
                  onChange={() => void change((d) => withChoice(d, it.id, me.id, !on), () => api.setChoice(token, it.id, !on))}
                />
                <span className="row-main">
                  <span className="row-title">{it.name}</span>
                  <span className="row-sub">{people.length ? `${people.join(', ')} ${people.length === 1 && people[0] !== 'you' ? 'is' : 'are'} in` : `Nobody yet: ${payer.id === me.id ? 'you cover' : `${first(payer.name)} covers`} it`}</span>
                </span>
                <span className="row-end">
                  <span className="num">{usd(Number(it.price_cents))}</span>
                  {on && share !== undefined && <span className="row-sub up">you {usd(share)}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <dl className="breakdown">
        <div><dt>Your items</dt><dd className="num">{usd(mine.items)}</dd></div>
        <div><dt>Your share of tax and tip</dt><dd className="num">{usd(mine.extras)}</dd></div>
        <div className="total"><dt>{iPaid ? 'Your part (you paid the bill)' : `You pay ${first(payer.name)}`}</dt><dd className="num">{usd(mine.total)}</dd></div>
      </dl>

      {open && !isOwner && !preview && (
        <button className="link" onClick={() => void change(null, () => api.setOutOfBill(token, !me.out_of_bill))}>
          {me.out_of_bill ? 'Actually, I was part of this bill' : 'I wasn’t part of this bill'}
        </button>
      )}

      {!isOwner && <p className="fine">This link is just for {first(me.name)}. Not you? Open your own link from the message.</p>}

      <section aria-label="Everyone">
        <h2 className="month">Everyone</h2>
        <ul className="list">
          {data.people.map((p) => {
            const st = responseStatus(p, payerOf(data));
            return (
              <li key={p.id} className="list-row">
                <span className="avatar" aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</span>
                <span className="row-main">
                  <span className="row-title">{p.id === me.id ? `${p.name} (you)` : p.name}</span>
                  <span className={`status ${st.tone}`}>{st.label}</span>
                </span>
                <span className="row-end num">{usd(totals.totals.get(p.id)?.total ?? 0)}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="fine">Shared with Marmoot. Only people with a link to this bill can see it.</p>

      {asking && (
        <div className="confirm-bar" role="region" aria-label="Confirm">
          {confirmed ? (
            <p className="confirmed">
              <Check size={18} /> <span>Confirmed, {usd(mine.total)}. {busy ? 'Saving…' : `Changes still save until ${first(owner.name)} closes the bill.`}</span>
            </p>
          ) : (
            <button className="pill primary wide" disabled={confirming || preview} onClick={() => void confirm()}>
              {confirming ? 'Confirming…' : `Confirm my items, ${usd(mine.total)}`}
            </button>
          )}
        </div>
      )}
    </main>
  );
}
