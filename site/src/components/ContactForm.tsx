import type { ReactNode } from 'react';
import { config } from '../config';
import { useI18n } from '../i18n/context';
import { pathFor } from '../routes';

/** Textes et réglages lus par src/contact-form.ts (script chargé uniquement sur cette page). */
export interface ContactFormData {
  endpoint: string;
  email: string;
  subject: string;
  labels: Record<string, string>;
  errors: { required: string; email: string; consent: string; summary: string };
  submit: string;
  sending: string;
  success: string;
  mailOpened: string;
  failure: string;
}

const control =
  'mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-base text-stone-900 shadow-sm ' +
  'focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 aria-invalid:border-red-600 aria-invalid:ring-red-600/20';

function Field({
  id,
  label,
  required,
  hint,
  optionalLabel,
  requiredLabel,
  className = '',
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  optionalLabel: string;
  requiredLabel: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-stone-800">
        {label}
        {required ? (
          <>
            <span aria-hidden="true" className="text-red-700"> *</span>
            <span className="sr-only"> ({requiredLabel})</span>
          </>
        ) : (
          <span className="font-normal text-stone-500"> ({optionalLabel})</span>
        )}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-stone-500">
          {hint}
        </p>
      )}
      {children}
      <p id={`${id}-error`} className="mt-1.5 text-sm font-medium text-red-700" hidden />
    </div>
  );
}

/**
 * Formulaire de contact « Hébergeurs ». Prérendu en HTML : il fonctionne sans JavaScript
 * (validation native du navigateur ; envoi vers contactEndpoint, ou mailto: si l'adresse est vide).
 * src/contact-form.ts ajoute les messages d'erreur accessibles et l'envoi sans changer de page.
 */
export function ContactForm() {
  const { t, lang } = useI18n();
  const f = t.providers.form;
  const endpoint = config.contactEndpoint;
  const email = config.contactEmail;
  const data: ContactFormData = {
    endpoint,
    email,
    subject: f.mailSubject,
    labels: {
      company: f.company,
      name: f.name,
      email: f.email,
      country: f.country,
      servers: f.servers,
      sites: f.sites,
      message: f.message,
    },
    errors: f.errors,
    submit: endpoint ? f.submit : f.submitMail,
    sending: f.sending,
    success: f.success,
    mailOpened: f.mailOpened,
    failure: f.failure,
  };
  const common = { optionalLabel: f.optional, requiredLabel: f.required };
  const describedBy = (id: string, hint = false) => [hint ? `${id}-hint` : '', `${id}-error`].filter(Boolean).join(' ');

  return (
    <form
      data-contact-form=""
      data-config={JSON.stringify(data)}
      action={endpoint || `mailto:${email}?subject=${encodeURIComponent(f.mailSubject)}`}
      method="post"
      encType={endpoint ? 'application/x-www-form-urlencoded' : 'text/plain'}
      className="relative rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8"
    >
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="source" value="hosting-providers" />

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="cf-company" label={f.company} required {...common}>
          <input id="cf-company" name="company" type="text" required maxLength={200} autoComplete="organization" aria-describedby={describedBy('cf-company')} data-field="" className={control} />
        </Field>
        <Field id="cf-name" label={f.name} required {...common}>
          <input id="cf-name" name="name" type="text" required maxLength={200} autoComplete="name" aria-describedby={describedBy('cf-name')} data-field="" className={control} />
        </Field>
        <Field id="cf-email" label={f.email} required {...common}>
          <input id="cf-email" name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email" spellCheck={false} aria-describedby={describedBy('cf-email')} data-field="" className={control} />
        </Field>
        <Field id="cf-country" label={f.country} required {...common}>
          <input id="cf-country" name="country" type="text" required maxLength={100} autoComplete="country-name" aria-describedby={describedBy('cf-country')} data-field="" className={control} />
        </Field>
        <Field id="cf-servers" label={f.servers} required {...common}>
          <select id="cf-servers" name="servers" required defaultValue="" aria-describedby={describedBy('cf-servers')} data-field="" className={control}>
            <option value="" disabled>{f.choose}</option>
            {f.serverRanges.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <Field id="cf-sites" label={f.sites} {...common}>
          <select id="cf-sites" name="sites" defaultValue="" aria-describedby={describedBy('cf-sites')} data-field="" className={control}>
            <option value="">{f.choose}</option>
            {f.siteRanges.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <Field id="cf-message" label={f.message} required hint={f.messageHint} className="sm:col-span-2" {...common}>
          <textarea id="cf-message" name="message" required rows={6} maxLength={5000} aria-describedby={describedBy('cf-message', true)} data-field="" className={control} />
        </Field>
      </div>

      {/* Champ piège contre les robots : invisible et hors de l'ordre de tabulation. */}
      <div className="absolute -left-[10000px] h-px w-px overflow-hidden" aria-hidden="true">
        <label htmlFor="cf-website">{f.honeypot}</label>
        <input id="cf-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      <div className="mt-6">
        <div className="flex items-start gap-3">
          <input
            id="cf-consent"
            name="consent"
            type="checkbox"
            value="yes"
            required
            aria-describedby="cf-consent-error"
            data-field=""
            className="mt-0.5 h-5 w-5 shrink-0 rounded border-stone-400 accent-brand-600"
          />
          <label htmlFor="cf-consent" className="text-sm text-stone-700">
            {f.consentBefore}
            <a href={pathFor('privacy', lang)} className="font-medium text-accent-text underline hover:text-brand-900">
              {f.consentLink}
            </a>
            {f.consentAfter}
            <span aria-hidden="true" className="text-red-700"> *</span>
            <span className="sr-only"> ({f.required})</span>
          </label>
        </div>
        <p id="cf-consent-error" className="mt-1.5 text-sm font-medium text-red-700" hidden />
      </div>

      <div className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-center">
        <button type="submit" className="btn-primary shrink-0 whitespace-nowrap px-5 py-3 text-base disabled:cursor-wait disabled:opacity-70">
          {data.submit}
        </button>
        {!endpoint && (
          <p className="text-xs text-stone-500">
            {f.mailNote} <span className="font-mono text-stone-700">{email}</span>.
          </p>
        )}
      </div>
      <p data-status="" role="status" aria-live="polite" tabIndex={-1} className="mt-5 text-sm empty:hidden" />
    </form>
  );
}
