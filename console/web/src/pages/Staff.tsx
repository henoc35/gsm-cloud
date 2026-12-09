import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ShieldCheck, ShieldOff, UserPlus } from 'lucide-react';
import { api, get, items, patch, post, queryClient, type Role, type StaffMember } from '../api';
import { ROLE_HELP, ROLE_LABEL, useMe } from '../auth';
import { DataTable, ErrorBox, Field, Modal, PageHeader, Q, useToast, When, type Column } from '../components/ui';
import { t } from '../i18n';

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
  const add = useMutation({ mutationFn: () => post('/staff', f), onSuccess: () => { toast(t('Invitation sent to {email}', { email: f.email })); setInvite(false); setF({ email: '', name: '', role: 'support' }); refresh(); } });
  const role = useMutation({ mutationFn: ({ id, role }: { id: Row['id']; role: Role }) => patch(`/staff/${id}`, { role }), onSuccess: () => { toast(t('Role changed: the member\'s sessions are closed')); refresh(); } });
  const toggle = useMutation({ mutationFn: (s: Row) => patch(`/staff/${s.id}`, { disabled: !s.disabled }), onSuccess: (_r, s) => { toast(s.disabled ? t('Member reactivated') : t('Member disabled: their sessions are closed')); refresh(); } });
  const remove = useMutation({ mutationFn: (id: Row['id']) => api('DELETE', `/staff/${id}`), onSuccess: () => { toast(t('Member removed')); setRemoving(null); refresh(); } });
  const cols: Column<Row>[] = [
    { key: 'who', header: t('Member'), cell: (s) => <span className="block"><span className="block font-medium">{s.name || '—'}{String(s.id) === String(me.id) && <span className="ml-1 text-xs font-normal text-stone-500">(vous)</span>}{s.disabled && <span className="ml-1.5 rounded bg-stone-200 px-1.5 text-[11px] font-normal text-stone-700">{t('disabled')}</span>}</span><span className="block text-xs text-stone-500">{s.email}</span></span> },
    { key: 'role', header: t('Role'), cell: (s) => String(s.id) === String(me.id) ? ROLE_LABEL[s.role] : (
      <select className="input w-auto py-1 text-xs" aria-label={t('Role of {email}', { email: s.email })} value={s.role} disabled={role.isPending} onChange={(e) => role.mutate({ id: s.id, role: e.target.value as Role })}>
        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
      </select>
    ) },
    { key: 'mfa', header: '2FA', cell: (s) => s.mfa && (s.mfa.totp || s.mfa.passkeys > 0)
      ? <span className="inline-flex items-center gap-1 text-xs text-emerald-800"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />{[s.mfa.totp && 'application', s.mfa.passkeys > 0 && t('{passkeys} key(s)', { passkeys: s.mfa.passkeys })].filter(Boolean).join(' + ')}</span>
      : <span className="inline-flex items-center gap-1 text-xs text-amber-800"><ShieldOff className="h-3.5 w-3.5" aria-hidden />{t('to set up')}</span> },
    { key: 'login', header: t('Last sign-in'), cell: (s) => s.invited ? <span className="text-xs text-stone-500">{t('invitation sent, never signed in')}</span> : <When iso={s.last_login_at} />, hideBelow: 'md' },
    { key: 'act', header: <span className="sr-only">{t('Actions')}</span>, align: 'right', cell: (s) => String(s.id) !== String(me.id) && (
      <span className="inline-flex gap-1">
        <button className="btn-ghost btn-sm" disabled={toggle.isPending} onClick={() => toggle.mutate(s)}>{s.disabled ? t('Reactivate') : t('Turn off')}</button>
        <button className="btn-ghost btn-sm text-red-700" onClick={() => setRemoving(s)}>{t('Remove')}</button>
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title={t('Team')} subtitle={t('Console members. A second factor is required from each one at their first sign-in.')}
        actions={<button className="btn-primary" onClick={() => setInvite(true)}><UserPlus className="h-4 w-4" aria-hidden />{t('Invite')}</button>} />
      <ErrorBox error={role.error ?? toggle.error} />
      <Q q={q}>{(d) => <DataTable caption={t('Team')} rows={items<Row>(d)} columns={cols} rowKey={(s) => s.id} />}</Q>
      <section className="mt-4 card p-4" aria-labelledby="roles-t">
        <h2 id="roles-t" className="mb-2 text-sm font-semibold">{t('Roles')}</h2>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">{ROLES.map((r) => <div key={r} className="contents"><dt className="font-medium">{ROLE_LABEL[r]}</dt><dd className="text-stone-600">{ROLE_HELP[r]}</dd></div>)}</dl>
      </section>
      <Modal open={invite} onClose={() => { add.reset(); setInvite(false); }} title={t('Invite a member')}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="E-mail" htmlFor="inv-email"><input id="inv-email" type="email" className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required autoFocus /></Field>
          <Field label={t('Name')} htmlFor="inv-name"><input id="inv-name" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label={t('Role')} htmlFor="inv-role" hint={ROLE_HELP[f.role]}>
            <select id="inv-role" className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
          </Field>
          <ErrorBox error={add.error} />
          <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setInvite(false)}>{t('Cancel')}</button><button className="btn-primary" disabled={add.isPending}>{t('Send the invitation')}</button></div>
        </form>
      </Modal>
      <Modal open={!!removing} onClose={() => { remove.reset(); setRemoving(null); }} title={t('Remove a member')}>
        <p className="text-sm text-stone-600">{t('{email} will lose access to the console right away and their sessions will be closed.', { email: removing?.email ?? '' })}</p>
        <ErrorBox error={remove.error} />
        <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setRemoving(null)}>{t('Cancel')}</button><button className="btn-danger" disabled={remove.isPending} onClick={() => remove.mutate(removing!.id)}>{t('Remove')}</button></div>
      </Modal>
    </>
  );
}
