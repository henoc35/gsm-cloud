import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import nodemailer from 'nodemailer';
import { renderMailHtml } from './mail-html.js';

export interface Mail { to: string; subject: string; text: string }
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
  return { async send(m) { await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text, html: renderMailHtml(m.subject, m.text) }); } };
}

export const templates = {
  loginCode: (name: string, code: string) => ({
    subject: `Code de connexion à la console Navirack Cloud : ${code}`,
    text: `Bonjour ${name},\n\nVotre code de connexion à la console Navirack Cloud est : ${code}\n\nIl est valable 10 minutes. Si vous n'avez pas demandé ce code, ignorez ce message et prévenez le propriétaire de la console.\n`,
  }),
  invite: (name: string, url: string, by: string) => ({
    subject: 'Invitation à la console Navirack Cloud',
    text: `Bonjour ${name},\n\n${by} vous a ajouté(e) à l'équipe de la console Navirack Cloud.\nConnectez-vous sur ${url} avec cette adresse e-mail : un code vous sera envoyé, puis vous configurerez un second facteur (application d'authentification ou clé d'accès), obligatoire.\n`,
  }),
  factorAdded: (name: string, what: string) => ({
    subject: 'Nouveau second facteur sur votre compte de la console Navirack Cloud',
    text: `Bonjour ${name},\n\n${what} vient d'être ajouté(e) à votre compte. Si ce n'est pas vous, prévenez immédiatement le propriétaire de la console.\n`,
  }),
};
