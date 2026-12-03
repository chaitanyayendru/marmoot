/**
 * Bill sheet logic shared by the owner's grid and the guest page: turning the
 * server's view into totals, plain-words statuses and the activity list, and closing
 * a sheet into a group expense.
 */
import { sheetShares, type SheetInput, type SheetResult } from '@marmoot/core';
import type { SheetData, SheetEvent, SheetPerson } from './api.ts';
import type { ExpenseItem, SheetRef } from './model.ts';
import { usd } from './money.ts';
import { waNumber } from './whatsapp.ts';

/** Who paid: the person marked, or the owner on sheets made before that was recorded. */
export function payerOf(d: SheetData): SheetPerson {
  return d.people.find((p) => p.paid) ?? d.people.find((p) => p.is_owner)!;
}

export function sheetInput(d: SheetData): SheetInput {
  const payer = payerOf(d);
  const choices = new Map<string, Map<string, boolean>>();
  for (const c of d.choices) {
    if (!choices.has(c.item_id)) choices.set(c.item_id, new Map());
    choices.get(c.item_id)!.set(c.person_id, c.is_in);
  }
  return {
    items: d.items.map((i) => ({ id: i.id, name: i.name, price: Number(i.price_cents) })),
    people: d.people.map((p) => p.id),
    paidBy: payer.id,
    tax: Number(d.sheet.tax_cents),
    tip: Number(d.sheet.tip_cents),
    defaultIn: d.sheet.default_in,
    choices,
    outOfBill: new Set(d.people.filter((p) => p.out_of_bill).map((p) => p.id)),
  };
}

export function sheetTotals(d: SheetData): SheetResult {
  return sheetShares(sheetInput(d));
}

/** Where a person is with the sheet, in words. Everyone, the owner too, confirms their own items. */
export function responseStatus(p: SheetPerson, payer?: SheetPerson): { label: string; tone: 'done' | 'out' | 'seen' | 'waiting' | 'owner' } {
  const paid = payer ? p.id === payer.id : p.is_owner;
  const base: { label: string; tone: 'done' | 'out' | 'seen' | 'waiting' | 'owner' } = p.out_of_bill
    ? { label: 'Not part of it', tone: 'out' }
    : p.responded_at
      ? { label: 'Confirmed', tone: 'done' }
      : p.is_owner
        ? { label: 'Not confirmed', tone: 'owner' }
        : p.viewed_at
          ? { label: 'Opened', tone: 'seen' }
          : { label: 'Not opened', tone: 'waiting' };
  return paid ? { label: `Paid, ${base.label.toLowerCase()}`, tone: base.tone } : base;
}

/** People who have confirmed their items, or said they weren't part of the bill. */
export function confirmedCount(d: SheetData): number {
  return d.people.filter((p) => p.responded_at || p.out_of_bill).length;
}

export function messageStatus(p: SheetPerson): string | null {
  if (p.is_owner) return null;
  switch (p.alert_status) {
    case 'queued': return 'Sending';
    case 'sent': return 'Message sent';
    case 'delivered': return 'Delivered';
    case 'read': return 'Read';
    case 'failed': return 'Not delivered';
    case 'no_phone': return 'No WhatsApp number';
    default: return p.has_phone ? 'Not sent yet' : 'No WhatsApp number';
  }
}

const first = (name: string) => name.split(/\s+/)[0] ?? name;

/** One line of the activity list, or null for events not worth showing. */
export function eventText(e: SheetEvent, d: SheetData): string | null {
  const who = (id: string | null) => first(d.people.find((p) => p.id === id)?.name ?? 'Someone');
  const self = e.actor_id === e.person_id;
  const item = e.detail ?? 'an item';
  switch (e.kind) {
    case 'created': return `${who(e.actor_id)} started the bill`;
    case 'viewed': return `${who(e.person_id)} opened it`;
    case 'in': return self ? `${who(e.person_id)}: in for ${item}` : `${who(e.actor_id)} put ${who(e.person_id)} in for ${item}`;
    case 'out': return self ? `${who(e.person_id)}: out of ${item}` : `${who(e.actor_id)} took ${who(e.person_id)} out of ${item}`;
    case 'all_out': return `${who(e.person_id)}: not part of this bill`;
    case 'back_in': return `${who(e.person_id)} is back in`;
    case 'done': return `${who(e.person_id)} finished choosing`;
    case 'item_added': return `${who(e.actor_id)} added ${item}`;
    case 'item_changed': return `${who(e.actor_id)} changed ${item}`;
    case 'item_removed': return `${who(e.actor_id)} removed ${item}`;
    case 'person_added': return `${who(e.actor_id)} added ${e.detail ?? who(e.person_id)}`;
    case 'sheet_changed': return `${who(e.actor_id)} changed the bill details`;
    case 'alert_sent': return `WhatsApp message to ${who(e.person_id)} sent`;
    case 'alert_delivered': return `WhatsApp message delivered to ${who(e.person_id)}`;
    case 'alert_read': return `${who(e.person_id)} read the WhatsApp message`;
    case 'alert_failed': return `WhatsApp message to ${who(e.person_id)} failed${e.detail ? `: ${e.detail}` : ''}`;
    case 'closed': return `${who(e.actor_id)} closed the bill`;
    case 'reopened': return `${who(e.actor_id)} reopened the bill`;
    default: return null;
  }
}

/** A phone number the server accepts (+ and digits), or null. */
export function e164(phone: string | undefined): string | null {
  const n = phone ? waNumber(phone) : null;
  return n ? `+${n}` : null;
}

/** The expense a closed sheet becomes: whoever paid, paid; everyone owes exactly their total. */
export function sheetExpense(ref: SheetRef, d: SheetData, totals: SheetResult, id: string, now: number): ExpenseItem | null {
  if (totals.total <= 0) return null;
  const amounts: Record<string, number> = {};
  for (const { personId, memberId } of ref.people) {
    const t = totals.totals.get(personId)?.total ?? 0;
    if (t > 0) amounts[memberId] = (amounts[memberId] ?? 0) + t;
  }
  const payer = ref.people.find((p) => p.personId === payerOf(d).id);
  if (!payer) return null;
  return {
    kind: 'expense',
    id,
    at: now,
    date: ref.date,
    description: d.sheet.title,
    category: ref.category,
    amount: totals.total,
    paidBy: payer.memberId,
    split: { method: 'exact', amounts },
  };
}

/**
 * One message for the group chat: what the bill is, and each person's own link.
 * Each link only lets that person change their own column.
 */
export function groupShareText(d: SheetData, totals: SheetResult, link: (token: string) => string): string {
  const owner = d.people.find((p) => p.is_owner);
  const others = d.people.filter((p) => !p.is_owner && p.token && !p.out_of_bill);
  const lines = [
    `${owner ? first(owner.name) : 'I'} shared a bill: ${d.sheet.title}, ${usd(totals.total)} (${d.items.length} item${d.items.length === 1 ? '' : 's'}).`,
    d.sheet.default_in
      ? "Open your link, untick anything you weren't part of, and tap Confirm. If you don't, you're in for everything."
      : 'Open your link, tick what you had, and tap Confirm.',
  ];
  const payer = payerOf(d);
  if (owner && payer && payer.id !== owner.id) lines.push(`${first(payer.name)} paid, so you'll pay ${first(payer.name)}.`);
  if (d.sheet.note) lines.push(d.sheet.note);
  lines.push('');
  for (const p of others) lines.push(`${first(p.name)}: ${link(p.token!)}`);
  return lines.join('\n');
}

/**
 * The amounts to type into Splitwise by hand (Add expense, then "split by exact
 * amounts"), so no Splitwise subscription or API key is needed.
 */
export function splitwiseText(d: SheetData, totals: SheetResult): string {
  const payer = payerOf(d);
  const lines = [`${d.sheet.title}: ${usd(totals.total)}, paid by ${payer?.name ?? 'me'}`, 'Split by exact amounts:'];
  for (const p of d.people) {
    const t = totals.totals.get(p.id)?.total ?? 0;
    if (t > 0 || p.id === payer?.id) lines.push(`${p.name}: ${usd(t)}`);
  }
  return lines.join('\n');
}
