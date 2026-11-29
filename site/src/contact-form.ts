// Formulaire « Hébergeurs » : validation accessible et envoi sans changer de page.
// Script autonome (sans React), chargé par entry-client.ts uniquement si la page contient le formulaire.
import type { ContactFormData } from './components/ContactForm';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function initContactForms(): void {
  document.querySelectorAll<HTMLFormElement>('form[data-contact-form]').forEach(init);
}

function init(form: HTMLFormElement): void {
  const cfg = JSON.parse(form.dataset.config ?? '{}') as ContactFormData;
  const fields = Array.from(form.querySelectorAll<Control>('[data-field]'));
  const status = form.querySelector<HTMLElement>('[data-status]');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const honeypot = form.querySelector<HTMLInputElement>('input[name="website"]');
  form.noValidate = true; // les messages ci-dessous remplacent les bulles natives

  const errorOf = (el: Control): string => {
    if (el instanceof HTMLInputElement && el.type === 'checkbox') return el.required && !el.checked ? cfg.errors.consent : '';
    const v = el.value.trim();
    if (el.required && !v) return cfg.errors.required;
    if (el instanceof HTMLInputElement && el.type === 'email' && v && !EMAIL_RE.test(v)) return cfg.errors.email;
    return '';
  };

  const show = (el: Control, msg: string): void => {
    const err = document.getElementById(`${el.id}-error`);
    if (err) {
      err.textContent = msg;
      err.hidden = !msg;
    }
    if (msg) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
  };

  const validate = (el: Control): boolean => {
    const msg = errorOf(el);
    show(el, msg);
    return !msg;
  };

  for (const el of fields) {
    // Après une première erreur, le message se met à jour pendant la saisie.
    el.addEventListener('input', () => el.hasAttribute('aria-invalid') && validate(el));
    el.addEventListener('change', () => el.hasAttribute('aria-invalid') && validate(el));
    el.addEventListener('blur', () => (el as HTMLInputElement).value && validate(el));
  }

  /** Message d'état, avec en option l'adresse de contact en lien. */
  const say = (text: string, kind: 'info' | 'ok' | 'error', withEmail = false): void => {
    if (!status) return;
    status.replaceChildren(document.createTextNode(text));
    if (withEmail) {
      const a = document.createElement('a');
      a.href = `mailto:${cfg.email}`;
      a.textContent = cfg.email;
      a.className = 'font-semibold underline';
      status.append(' ', a, '.');
    }
    status.className =
      'mt-5 rounded-lg border px-4 py-3 text-sm ' +
      (kind === 'ok'
        ? 'border-brand-300 bg-brand-50 text-brand-900'
        : kind === 'error'
          ? 'border-red-300 bg-red-50 text-red-800'
          : 'border-stone-200 bg-stone-50 text-stone-700');
  };

  const busy = (on: boolean): void => {
    if (!button) return;
    button.disabled = on;
    button.textContent = on ? cfg.sending : cfg.submit;
  };

  const reset = (): void => {
    form.reset();
    fields.forEach((el) => show(el, ''));
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const invalid = fields.filter((el) => !validate(el));
    if (invalid.length) {
      say(cfg.errors.summary, 'error');
      invalid[0].focus();
      return;
    }
    // Robot probable : on fait comme si l'envoi avait réussi, sans rien envoyer.
    if (honeypot && honeypot.value) {
      reset();
      say(cfg.success, 'ok');
      return;
    }

    const data = new FormData(form);
    data.delete('website');

    if (!cfg.endpoint) {
      const body = Object.entries(cfg.labels)
        .map(([key, label]) => {
          const v = String(data.get(key) ?? '').trim();
          return key === 'message' ? `\n${label} :\n${v}` : `${label} : ${v || '—'}`;
        })
        .join('\n');
      const company = String(data.get('company') ?? '').trim();
      const subject = company ? `${cfg.subject} — ${company}` : cfg.subject;
      window.location.href = `mailto:${cfg.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      say(cfg.mailOpened, 'info', true);
      return;
    }

    busy(true);
    try {
      const params = new URLSearchParams();
      data.forEach((v, k) => params.append(k, String(v)));
      const res = await fetch(cfg.endpoint, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: params,
      });
      if (!res.ok) throw new Error(String(res.status));
      reset();
      say(cfg.success, 'ok');
    } catch {
      say(cfg.failure, 'error', true);
    } finally {
      busy(false);
      status?.focus();
    }
  });
}
