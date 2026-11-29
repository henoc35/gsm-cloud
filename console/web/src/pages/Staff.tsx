import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ShieldCheck, ShieldOff, UserPlus } from 'lucide-react';
import { api, get, items, patch, post, queryClient, type Role, type StaffMember } from '../api';
import { ROLE_HELP, ROLE_LABEL, useMe } from '../auth';
import { DataTable, ErrorBox, Field, Modal, PageHeader, Q, useToast, When, type Column } from '../components/ui';

type Row = StaffMember;
const ROLES = Object.keys(ROLE_LABEL) as Role[];

export function StaffPage() {
  const me = useMe();
  const toast = useToast();
  const q = useQuery({ queryKey: ['staff'], queryFn: () => get<Row[]>('/staff') });
  const [invite, setInvite] = useState(false);
  const [f, setF] = useState({ email: '', name: '', role: 'support' as Role });
  const [removing, setRemoving] = useState<Row | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['staff'] });
  const add = useMutation({ mutationFn: () => post('/staff', f), onSuccess: () => { toast(`Invitation envoyée à ${f.email}`); setInvite(false); setF({ email: '', name: '', role: 'support' }); refresh(); } });
  const role = useMutation({ mutationFn: ({ id, role }: { id: Row['id']; role: Role }) => patch(`/staff/${id}`, { role }), onSuccess: () => { toast('Rôle modifié — les sessions du membre sont fermées'); refresh(); } });
  const toggle = useMutation({ mutationFn: (s: Row) => patch(`/staff/${s.id}`, { disabled: !s.disabled }), onSuccess: (_r, s) => { toast(s.disabled ? 'Membre réactivé' : 'Membre désactivé — ses sessions sont fermées'); refresh(); } });
  const remove = useMutation({ mutationFn: (id: Row['id']) => api('DELETE', `/staff/${id}`), onSuccess: () => { toast('Membre retiré'); setRemoving(null); refresh(); } });
  const cols: Column<Row>[] = [
    { key: 'who', header: 'Membre', cell: (s) => <span className="block"><span className="block font-medium">{s.name || '—'}{String(s.id) === String(me.id) && <span className="ml-1 text-xs font-normal text-stone-500">(vous)</span>}{s.disabled && <span className="ml-1.5 rounded bg-stone-200 px-1.5 text-[11px] font-normal text-stone-700">désactivé</span>}</span><span className="block text-xs text-stone-500">{s.email}</span></span> },
    { key: 'role', header: 'Rôle', cell: (s) => String(s.id) === String(me.id) ? ROLE_LABEL[s.role] : (
      <select className="input w-auto py-1 text-xs" aria-label={`Rôle de ${s.email}`} value={s.role} disabled={role.isPending} onChange={(e) => role.mutate({ id: s.id, role: e.target.value as Role })}>
        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
      </select>
    ) },
    { key: 'mfa', header: '2FA', cell: (s) => s.mfa && (s.mfa.totp || s.mfa.passkeys > 0)
      ? <span className="inline-flex items-center gap-1 text-xs text-emerald-800"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />{[s.mfa.totp && 'application', s.mfa.passkeys > 0 && `${s.mfa.passkeys} clé(s)`].filter(Boolean).join(' + ')}</span>
      : <span className="inline-flex items-center gap-1 text-xs text-amber-800"><ShieldOff className="h-3.5 w-3.5" aria-hidden />à configurer</span> },
    { key: 'login', header: 'Dernière connexion', cell: (s) => s.invited ? <span className="text-xs text-stone-500">invitation envoyée, jamais connecté</span> : <When iso={s.last_login_at} />, hideBelow: 'md' },
    { key: 'act', header: <span className="sr-only">Actions</span>, align: 'right', cell: (s) => String(s.id) !== String(me.id) && (
      <span className="inline-flex gap-1">
        <button className="btn-ghost btn-sm" disabled={toggle.isPending} onClick={() => toggle.mutate(s)}>{s.disabled ? 'Réactiver' : 'Désactiver'}</button>
        <button className="btn-ghost btn-sm text-red-700" onClick={() => setRemoving(s)}>Retirer</button>
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Équipe" subtitle="Membres de la console. Un second facteur est exigé de chacun dès la première connexion."
        actions={<button className="btn-primary" onClick={() => setInvite(true)}><UserPlus className="h-4 w-4" aria-hidden />Inviter</button>} />
      <ErrorBox error={role.error ?? toggle.error} />
      <Q q={q}>{(d) => <DataTable caption="Équipe" rows={items<Row>(d)} columns={cols} rowKey={(s) => s.id} />}</Q>
      <section className="mt-4 card p-4" aria-labelledby="roles-t">
        <h2 id="roles-t" className="mb-2 text-sm font-semibold">Rôles</h2>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">{ROLES.map((r) => <div key={r} className="contents"><dt className="font-medium">{ROLE_LABEL[r]}</dt><dd className="text-stone-600">{ROLE_HELP[r]}</dd></div>)}</dl>
      </section>
      <Modal open={invite} onClose={() => { add.reset(); setInvite(false); }} title="Inviter un membre">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="E-mail" htmlFor="inv-email"><input id="inv-email" type="email" className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required autoFocus /></Field>
          <Field label="Nom" htmlFor="inv-name"><input id="inv-name" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Rôle" htmlFor="inv-role" hint={ROLE_HELP[f.role]}>
            <select id="inv-role" className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
          </Field>
          <ErrorBox error={add.error} />
          <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setInvite(false)}>Annuler</button><button className="btn-primary" disabled={add.isPending}>Envoyer l'invitation</button></div>
        </form>
      </Modal>
      <Modal open={!!removing} onClose={() => { remove.reset(); setRemoving(null); }} title="Retirer un membre">
        <p className="text-sm text-stone-600">{removing?.email} perdra immédiatement l'accès à la console et ses sessions seront fermées.</p>
        <ErrorBox error={remove.error} />
        <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setRemoving(null)}>Annuler</button><button className="btn-danger" disabled={remove.isPending} onClick={() => remove.mutate(removing!.id)}>Retirer</button></div>
      </Modal>
    </>
  );
}
