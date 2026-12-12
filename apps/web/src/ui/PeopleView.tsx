import { useState, type Dispatch, type FormEvent } from 'react';
import { ChevronLeft, Contact, Plus } from 'lucide-react';
import { go } from '../App.tsx';
import { APP_NAMES, memberInUse, newMember, railsFor, type Action, type Group, type Member, type PayApp } from '../model.ts';
import { waNumber } from '../whatsapp.ts';
import { useAccount } from '../account.tsx';
import { canPickContacts, newPeople, pickContacts } from '../contacts.ts';
import { Notice, NotSaving, Sheet } from './bits.tsx';

const FIELDS: { app: PayApp; label: string; placeholder: string }[] = [
  { app: 'venmo', label: 'Venmo username', placeholder: '@username' },
  { app: 'zelle', label: 'Zelle email or phone', placeholder: 'name@example.com' },
  { app: 'paypal', label: 'PayPal.me name', placeholder: 'paypal.me/name' },
  { app: 'cashapp', label: 'Cash App $cashtag', placeholder: '$cashtag' },
];

export function PeopleView({ group, dispatch, saved }: { group: Group; dispatch: Dispatch<Action>; saved: boolean }) {
  const [editing, setEditing] = useState<Member | null>(null);
  const [newName, setNewName] = useState('');
  const [groupName, setGroupName] = useState(group.name);
  const [confirmDelete, setConfirmDelete] = useState<false | 'leave' | 'everyone'>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const account = useAccount();
  const creator = !!group.shared && !!account.owner[group.id];

  async function deleteForEveryone() {
    if (!account.sync) return;
    setDeleteError(null);
    try {
      await account.sync.destroy(group.id);
      go('/');
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Could not delete the group.');
    }
  }

  const [contactNote, setContactNote] = useState<string | null>(null);

  async function addFromContacts() {
    setContactNote(null);
    try {
      const picked = await pickContacts(true);
      if (!picked.length) return;
      const { add, already } = newPeople(picked, group.members);
      for (const p of add) dispatch({ type: 'addMember', group: group.id, member: newMember(p.name, p.phone) });
      const parts = [];
      if (add.length) parts.push(`Added ${add.map((p) => p.name).join(', ')}.`);
      if (already.length) parts.push(`Already here: ${already.map((p) => p.name).join(', ')}.`);
      setContactNote(parts.join(' '));
    } catch (e) {
      setContactNote(e instanceof Error ? `Couldn't open your contacts: ${e.message}` : "Couldn't open your contacts.");
    }
  }

  function add(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const m = newMember(newName);
    dispatch({ type: 'addMember', group: group.id, member: m });
    setNewName('');
    setEditing(m);
  }

  return (
    <main className="page mid-page">
      <header className="topbar">
        <a className="back" href={`#/g/${group.id}`}><ChevronLeft size={22} /> {group.name}</a>
      </header>
      {!saved && <NotSaving />}
      <h1>People & settings</h1>
      <p className="fine">A WhatsApp number lets reminders go straight to that person. Payment apps decide who can pay whom.</p>

      <ul className="list">
        {group.members.map((m) => {
          const apps = railsFor(m).map((a) => APP_NAMES[a as PayApp | 'cash']);
          return (
            <li key={m.id}>
              <button className="list-row as-button" onClick={() => setEditing(m)}>
                <span className="avatar" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
                <span className="row-main">
                  <span className="row-title">{m.name}{m.id === group.me && m.name !== 'You' ? ' (you)' : ''}</span>
                  <span className="row-sub">
                    {group.shared ? (m.userId ? 'Joined, ' : 'Not joined yet, ') : ''}
                    {apps.length ? apps.join(', ') : 'No payment apps yet'}
                    {m.id !== group.me && !waNumber(m.phone) ? ', no WhatsApp number' : ''}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <form className="add-row" onSubmit={add}>
        <input aria-label="New person's name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Add someone" />
        <button className="pill" disabled={!newName.trim()}><Plus size={16} /> Add</button>
      </form>
      {canPickContacts() ? (
        <button className="pill wide" onClick={() => void addFromContacts()}>
          <Contact size={16} /> Add from contacts
        </button>
      ) : (
        <p className="fine">Quicker: tap the person-with-a-plus icon on the group and share its invite link. People add themselves, no numbers to type.</p>
      )}
      {contactNote && <Notice>{contactNote}</Notice>}

      <section className="stack danger-zone" aria-label="Group settings">
        <label className="field">
          <span>Group name</span>
          <input value={groupName} onChange={(e) => setGroupName(e.target.value)} onBlur={() => dispatch({ type: 'renameGroup', group: group.id, name: groupName })} />
        </label>
        {deleteError && <Notice tone="warn">{deleteError}</Notice>}
        {confirmDelete === 'everyone' ? (
          <div className="confirm">
            <p>Delete {group.name} for everyone? Its expenses, balances and history are gone from every phone. This can’t be undone.</p>
            <div className="two">
              <button className="pill" onClick={() => setConfirmDelete(false)}>Keep it</button>
              <button className="pill danger" onClick={() => void deleteForEveryone()}>Delete for everyone</button>
            </div>
          </div>
        ) : confirmDelete === 'leave' ? (
          <div className="confirm">
            <p>
              {group.shared
                ? `Leave ${group.name}? It disappears from your phones. Everyone else keeps it, with your expenses in it.`
                : `Delete ${group.name} and everything in it from this device?`}
            </p>
            <div className="two">
              <button className="pill" onClick={() => setConfirmDelete(false)}>{group.shared ? 'Stay' : 'Keep it'}</button>
              <button className="pill danger" onClick={() => { dispatch({ type: 'deleteGroup', group: group.id }); go('/'); }}>{group.shared ? 'Leave group' : 'Delete group'}</button>
            </div>
          </div>
        ) : (
          <div className="stack tight">
            {creator && <button className="link danger" onClick={() => setConfirmDelete('everyone')}>Delete this group for everyone</button>}
            <button className="link danger" onClick={() => setConfirmDelete('leave')}>{group.shared ? 'Leave this group' : 'Delete this group'}</button>
            {group.shared && !creator && <p className="fine">Only the person who created {group.name} can delete it for everyone.</p>}
          </div>
        )}
      </section>

      {editing && (
        <MemberSheet
          member={editing}
          isMe={editing.id === group.me}
          inUse={memberInUse(group, editing.id) || !!editing.userId}
          onSave={(m) => { dispatch({ type: 'updateMember', group: group.id, member: m }); setEditing(null); }}
          onRemove={() => { dispatch({ type: 'removeMember', group: group.id, member: editing.id }); setEditing(null); }}
          onClose={() => setEditing(null)}
        />
      )}
    </main>
  );
}

function MemberSheet({ member, isMe, inUse, onSave, onRemove, onClose }: { member: Member; isMe: boolean; inUse: boolean; onSave: (m: Member) => void; onRemove: () => void; onClose: () => void }) {
  const [draft, setDraft] = useState(member);
  const badPhone = draft.phone.trim() !== '' && waNumber(draft.phone) === null;
  return (
    <Sheet title={member.name} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (draft.name.trim() && !badPhone) onSave({ ...draft, name: draft.name.trim() }); }}>
        <label className="field">
          <span>Name</span>
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="field">
          <span>WhatsApp number</span>
          <span className="add-row">
            <input type="tel" value={draft.phone} inputMode="tel" placeholder="+1 404 555 0101" aria-invalid={badPhone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
            {canPickContacts() && (
              <button
                type="button"
                className="pill"
                aria-label="Pick from contacts"
                onClick={() => {
                  void pickContacts(false).then(
                    ([c]) => c && setDraft((d) => ({ ...d, phone: c.phone || d.phone, name: d.name.trim() && d.name !== 'You' ? d.name : c.name })),
                    () => undefined,
                  );
                }}
              >
                <Contact size={16} />
              </button>
            )}
          </span>
          {badPhone && <span className="warn-text">Include the country code, like +1 or +91.</span>}
        </label>
        <fieldset className="stack tight">
          <legend>How {isMe ? 'you' : draft.name.trim() || 'they'} can be paid</legend>
          {FIELDS.map((f) => (
            <label key={f.app} className="field">
              <span>{f.label}</span>
              <input value={draft.handles[f.app] ?? ''} placeholder={f.placeholder} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setDraft({ ...draft, handles: { ...draft.handles, [f.app]: e.target.value } })} />
            </label>
          ))}
          <label className="check">
            <input type="checkbox" checked={draft.cash} onChange={(e) => setDraft({ ...draft, cash: e.target.checked })} />
            <span>Can settle in cash</span>
          </label>
        </fieldset>
        <button className="pill primary wide" disabled={!draft.name.trim() || badPhone}>Save</button>
        {!isMe && (inUse ? <p className="fine">{member.userId ? `${member.name} has joined with their own account, so they stay in the group.` : `${member.name} is in some expenses, so they stay in the group.`}</p> : <button type="button" className="link danger" onClick={onRemove}>Remove {member.name}</button>)}
      </form>
    </Sheet>
  );
}
