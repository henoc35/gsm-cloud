import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Role } from './lib/audit.js';
import { as, makeApp, makeCustomer, req, type Sess, type TestApp } from './test/helpers.js';

let t: TestApp;
const S: Partial<Record<Role, Sess>> = {};
let cust: Awaited<ReturnType<typeof makeCustomer>>;

beforeAll(async () => {
  t = await makeApp();
  for (const r of ['owner', 'admin', 'support', 'finance', 'readonly'] as Role[]) S[r] = await as(t, r);
  cust = await makeCustomer(t, { servers: 2, subscription: true });
});
afterAll(async () => { await t.app.close(); });

const ALL: Role[] = ['owner', 'admin', 'support', 'finance', 'readonly'];
type Case = [string, 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', () => string, Role[], unknown?];

/**
 * Permission matrix: for every role outside the allowed list the route answers 403. Bodies are deliberately
 * invalid or empty where possible: a permitted role gets past the role check (any status but 401/403).
 */
const cases: Case[] = [
  ['dashboard', 'GET', () => '/api/dashboard', ALL],
  ['customers list', 'GET', () => '/api/customers', ALL],
  ['customer patch', 'PATCH', () => `/api/customers/${cust.customer.id}`, ['owner', 'admin'], { tags: ['vip'] }],
  ['customer suspend', 'POST', () => `/api/customers/${cust.customer.id}/suspend`, ['owner', 'admin'], {}],
  ['customer close', 'POST', () => `/api/customers/${cust.customer.id}/close`, ['owner', 'admin'], {}],
  ['impersonate', 'POST', () => `/api/customers/${cust.customer.id}/impersonate`, ['owner', 'admin', 'support'], {}],
  ['note', 'POST', () => `/api/customers/${cust.customer.id}/notes`, ['owner', 'admin', 'support'], {}],
  ['credit', 'POST', () => `/api/customers/${cust.customer.id}/credit`, ['owner', 'finance'], {}],
  ['plans list', 'GET', () => '/api/plans', ALL],
  ['plan create', 'POST', () => '/api/plans', ['owner', 'admin'], {}],
  ['plan patch', 'PATCH', () => '/api/plans/1', ['owner', 'admin'], { bad: 1 }],
  ['subscriptions', 'GET', () => '/api/subscriptions', ALL],
  ['change plan', 'POST', () => `/api/subscriptions/${cust.sub.id}/change-plan`, ['owner', 'admin', 'finance'], {}],
  ['cancel at end', 'POST', () => `/api/subscriptions/${cust.sub.id}/cancel`, ['owner', 'admin', 'finance'], { at_period_end: true }],
  ['cancel now', 'POST', () => `/api/subscriptions/${cust.sub.id}/cancel`, ['owner', 'finance'], { at_period_end: false }],
  ['resume', 'POST', () => `/api/subscriptions/${cust.sub.id}/resume`, ['owner', 'admin', 'finance'], {}],
  ['invoices', 'GET', () => '/api/invoices', ALL],
  ['void', 'POST', () => '/api/invoices/999999/void', ['owner', 'finance'], {}],
  ['mark paid', 'POST', () => '/api/invoices/999999/mark-paid', ['owner', 'finance'], {}],
  ['payments', 'GET', () => '/api/payments', ALL],
  ['refund', 'POST', () => '/api/payments/999999/refund', ['owner', 'finance'], {}],
  ['servers', 'GET', () => '/api/servers', ALL],
  ['panels', 'GET', () => '/api/panels', ALL],
  ['panel create', 'POST', () => '/api/panels', ['owner', 'admin'], {}],
  ['panel upgrade', 'POST', () => `/api/panels/${cust.panel.id}/upgrade`, ['owner', 'admin'], {}],
  ['panel restart', 'POST', () => '/api/panels/999999/restart', ['owner', 'admin'], {}],
  ['licences', 'GET', () => '/api/licences', ALL],
  ['licence create', 'POST', () => '/api/licences', ['owner', 'admin'], {}],
  ['licence revoke', 'POST', () => '/api/licences/999999/revoke', ['owner', 'admin'], {}],
  ['staff list', 'GET', () => '/api/staff', ['owner']],
  ['staff invite', 'POST', () => '/api/staff', ['owner'], {}],
  ['audit', 'GET', () => '/api/audit', ['owner', 'admin']],
  ['settings read', 'GET', () => '/api/settings', ['owner', 'admin', 'finance']],
  ['settings write', 'PUT', () => '/api/settings', ['owner', 'admin'], { trial_days: 'x' }],
  ['alerts', 'GET', () => '/api/alerts', ALL],
  ['alert resolve', 'POST', () => '/api/alerts/999999/resolve', ['owner', 'admin', 'support', 'finance'], {}],
];

describe('roles per route', () => {
  for (const [name, method, url, allowed, body] of cases) {
    it(`${name}: ${allowed.join(', ')}`, async () => {
      for (const role of ALL) {
        const r = await req(t, S[role]!, method, url(), body);
        if (allowed.includes(role)) expect([401, 403], `${role} ${name}: ${r.body}`).not.toContain(r.statusCode);
        else {
          expect(r.statusCode, `${role} ${name}`).toBe(403);
          expect(r.json().code).toBe('forbidden');
        }
      }
    });
  }

  it('refuses everything without a session', async () => {
    for (const [, method, url] of cases) expect((await req(t, null, method, url(), {})).statusCode).toBe(401);
  });
});
