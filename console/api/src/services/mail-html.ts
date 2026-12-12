import { t } from '../lib/i18n.js';
/**
 * HTML version of the console mails, in the Navirack charter. The plain text stays the reference: the HTML is
 * derived from it (paragraphs, links, one-time code), so both parts always say the same thing. Table layout and
 * inline styles only, with system fonts after the charter's, since mail clients ignore web fonts.
 */
const C = { bg: '#F6F7FB', surface: '#FFFFFF', line: '#DADDEB', ink: '#1A1D45', muted: '#565C7D', shell: '#252C6B', accent: '#F4A300', accentText: '#94540A' };
const FONT = "Gantari, 'Segoe UI', Helvetica, Arial, sans-serif";
const DISPLAY = "'Bai Jamjuree', Gantari, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'Azeret Mono', Consolas, 'Courier New', monospace";
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const links = (s: string) => esc(s).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)»]/g, (u) => `<a href="${u}" style="color:${C.accentText};text-decoration:underline;word-break:break-all">${u}</a>`);

export function renderMailHtml(subject: string, text: string, footer = t('Navirack Cloud: automatic message from the operations console.')): string {
  const blocks = text.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px">${p.split('\n').map((l) => {
    const code = /^(.*:\s*)(\d{6})$/.exec(l);
    return code
      ? `${links(code[1])}<br><span style="display:inline-block;margin-top:8px;font-family:${MONO};font-size:28px;letter-spacing:6px;color:${C.ink};background:${C.bg};border:1px solid ${C.line};border-radius:10px;padding:8px 14px">${code[2]}</span>`
      : links(l);
  }).join('<br>')}</p>`).join('\n');
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.surface};border:1px solid ${C.line};border-radius:14px;border-collapse:separate;overflow:hidden">
<tr><td style="background:${C.shell};padding:18px 28px;border-radius:13px 13px 0 0;font-family:${DISPLAY};font-size:19px;font-weight:600;color:#FFFFFF;letter-spacing:-0.01em">navirack<span style="color:${C.accent}"> ·</span> <span style="font-family:${FONT};font-size:14px;font-weight:400;color:#B9BEE6">Console</span></td></tr>
<tr><td style="padding:28px 28px 12px;font-family:${FONT};font-size:16px;line-height:24px;color:${C.ink}">
<h1 style="margin:0 0 20px;font-family:${DISPLAY};font-size:22px;line-height:28px;font-weight:600;color:${C.ink}">${esc(subject)}</h1>
${blocks}
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid ${C.line};font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted}">${esc(footer)}</td></tr>
</table></td></tr></table>
</body></html>`;
}
