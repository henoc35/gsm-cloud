import { createContext, useContext } from 'react';
import type { Role, Staff } from './api';

export const MeCtx = createContext<Staff | null>(null);
export const useMe = () => useContext(MeCtx)!;

/**
 * What each console role may do (CONTRACT.md § Conventions, aligned on console/api's PERM table). The UI only hides
 * what a role cannot do; the API enforces the same rules and answers 403 anyway.
 */
const RULES = {
  'staff.manage': ['owner'],
  'customer.edit': ['owner', 'admin'],
  'customer.suspend': ['owner', 'admin'],
  'customer.close': ['owner', 'admin'],
  'customer.impersonate': ['owner', 'admin', 'support'],
  'customer.notes': ['owner', 'admin', 'support'],
  'customer.credit': ['owner', 'finance'],
  'subscription.manage': ['owner', 'admin', 'finance'],
  'subscription.cancel_now': ['owner', 'finance'],
  'invoice.void': ['owner', 'finance'],
  'invoice.mark_paid': ['owner', 'finance'],
  'payment.refund': ['owner', 'finance'],
  'panel.manage': ['owner', 'admin'],
  'licence.manage': ['owner', 'admin'],
  'alert.read': ['owner', 'admin', 'support', 'finance', 'readonly'],
  'alert.resolve': ['owner', 'admin', 'support', 'finance'],
  'audit.read': ['owner', 'admin'],
  'settings.read': ['owner', 'admin', 'finance'],
  'settings.edit': ['owner', 'admin'],
} satisfies Record<string, Role[]>;
export type Action = keyof typeof RULES;

export const can = (role: Role | undefined, action: Action) => !!role && (RULES[action] as Role[]).includes(role);
export const useCan = () => { const me = useContext(MeCtx); return (a: Action) => can(me?.role, a); };

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Propriétaire', admin: 'Administrateur', support: 'Support', finance: 'Finance', readonly: 'Lecture seule',
};
export const ROLE_HELP: Record<Role, string> = {
  owner: 'Tout, y compris l’équipe et les actions de facturation destructives.',
  admin: 'Tout sauf la gestion de l’équipe et les actions de facturation destructives.',
  support: 'Lecture, notes internes, connexion « en tant que » avec motif.',
  finance: 'Lecture et actions de facturation (avoirs, remboursements, factures).',
  readonly: 'Lecture seule.',
};
