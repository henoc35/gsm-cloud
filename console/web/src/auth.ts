import { createContext, useContext } from 'react';
import type { Role, Staff } from './api';
import { t } from './i18n';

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
  owner: t('Owner'), admin: t('Administrator'), support: 'Support', finance: 'Finance', readonly: t('Read-only'),
};
export const ROLE_HELP: Record<Role, string> = {
  owner: t('Everything, including the team and destructive billing actions.'),
  admin: t('Everything except team management and destructive billing actions.'),
  support: t('Read access, internal notes, "sign in as" with a reason.'),
  finance: t('Read access and billing actions (credit notes, refunds, invoices).'),
  readonly: t('Read-only.'),
};
