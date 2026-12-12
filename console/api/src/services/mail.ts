import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import nodemailer from 'nodemailer';
import { renderMailHtml } from './mail-html.js';
import { t } from '../lib/i18n.js';

/** `footer`: last line of the HTML part (customer mails do not come from the operations console). */
export interface Mail { to: string; subject: string; text: string; footer?: string }
export interface Mailer { send(m: Mail): Promise<void> }

/** Tests: keeps the messages in memory. */
export class MemoryMailer implements Mailer {
  sent: Mail[] = [];
  async send(m: Mail) { this.sent.push(m); }
  last(to?: string) { return [...this.sent].reverse().find((m) => !to || m.to.toLowerCase() === to.toLowerCase()); }
}

/**
 * Development without a relay: each message is written to a file of the outbox directory, never to the process
 * log (messages carry sign-in codes).
 */
export class OutboxMailer implements Mailer {
  constructor(private dir: string) {}
  async send(m: Mail) {
    const d = resolve(this.dir);
    mkdirSync(d, { recursive: true, mode: 0o700 });
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${m.to.replace(/[^a-z0-9@._-]/gi, '_')}.txt`;
    writeFileSync(join(d, name), `To: ${m.to}\nSubject: ${m.subject}\n\n${m.text}\n`, { mode: 0o600 });
  }
}

export function smtpMailer(url: string, from: string): Mailer {
  const transport = nodemailer.createTransport(url);
  return { async send(m) { await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text, html: renderMailHtml(m.subject, m.text, m.footer) }); } };
}

export const templates = {
  loginCode: (name: string, code: string) => ({
    subject: t('Navirack Cloud console sign-in code: {code}', { code }),
    text: t('Hello {name},\n\nYour Navirack Cloud console sign-in code is: {code}\n\nIt is valid for 10 minutes. If you did not ask for this code, ignore this message and warn the console owner.\n', { name, code }),
  }),
  invite: (name: string, url: string, by: string) => ({
    subject: t('Invitation to the Navirack Cloud console'),
    text: t('Hello {name},\n\n{by} added you to the Navirack Cloud console team.\nSign in at {url} with this e-mail address: a code will be sent to you, then you will set up a second factor (authenticator app or passkey), which is mandatory.\n', { name, by, url }),
  }),
  portalLoginCode: (name: string, code: string) => ({
    subject: t('Your Navirack Cloud sign-in code: {code}', { code }),
    text: t('Hello {name},\n\nYour Navirack Cloud sign-in code is: {code}\n\nIt is valid for 10 minutes. If you did not ask for this code, you can ignore this message.\n', { name, code }),
    footer: t('Navirack Cloud: automatic message, please do not reply.'),
  }),
  portalWelcome: (name: string, code: string, url: string) => ({
    subject: t('Welcome to Navirack Cloud: your code {code}', { code }),
    text: t('Hello {name},\n\nThank you for signing up for Navirack Cloud. To confirm your e-mail address and open your account, enter this code: {code}\n\nIt is valid for 10 minutes. You can sign in again at any time at {url}.\n\nIf you did not sign up, ignore this message: nothing will be done without this code.\n', { name, code, url }),
    footer: t('Navirack Cloud: automatic message, please do not reply.'),
  }),
  factorAdded: (name: string, what: string) => ({
    subject: t('New second factor on your Navirack Cloud console account'),
    text: t('Hello {name},\n\n{what} was just added to your account. If this was not you, warn the console owner at once.\n', { name, what }),
  }),
};
