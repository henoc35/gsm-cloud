import { t } from '../lib/i18n.js';
/**
 * Minimal PDF writer for invoices (no dependency). It uses the standard Helvetica fonts that every PDF reader
 * provides (no embedding) with WinAnsiEncoding, which covers French text and the euro sign. Text only, A4,
 * automatic page breaks: enough for an invoice, a few KB per file, no headless browser, no native module.
 * Colours follow the Navirack charter: ink #1A1D45 for text, indigo #252C6B and saffron #F4A300 for the top band.
 */

const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
  0x202f: 0x20, 0x2009: 0x20, 0x2192: 0x3e,
};

/** PDF string literal in WinAnsi: unknown characters become "?". */
function pdfString(s: string): string {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    let b: number;
    if (cp < 0x80) b = cp;
    else if (CP1252[cp] !== undefined) b = CP1252[cp];
    else if (cp >= 0xa0 && cp <= 0xff) b = cp;
    else b = 0x3f;
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += '\\' + String.fromCharCode(b);
    else if (b < 0x20) out += ' ';
    else out += String.fromCharCode(b);
  }
  return `(${out})`;
}

// Average glyph widths of Helvetica (per 1000 em) — good enough to right-align amounts.
const W_DIGIT = 556, W_SPACE = 278, W_UPPER = 667, W_LOWER = 500;
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += /[0-9]/.test(ch) ? W_DIGIT : /\s/.test(ch) ? W_SPACE : /[A-Z]/.test(ch) ? W_UPPER : /[.,:;'|!il]/.test(ch) ? 250 : W_LOWER;
  return (w * size) / 1000;
}

/** Colour as #rrggbb. */
type Hex = string;
export interface PdfText { x: number; y: number; text: string; size?: number; bold?: boolean; align?: 'left' | 'right'; color?: Hex }
export interface PdfLine { x1: number; y1: number; x2: number; y2: number }
export interface PdfRect { x: number; y: number; w: number; h: number; color: Hex }
export interface PdfPage { texts: PdfText[]; lines: PdfLine[]; rects?: PdfRect[] }

const INK: Hex = '#1A1D45', LINE: Hex = '#767DA4', INDIGO: Hex = '#252C6B', SAFFRON: Hex = '#F4A300';
const rgb = (h: Hex) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

export function buildPdf(pages: PdfPage[], title: string): Buffer {
  const objects: string[] = [];
  const add = (body: string) => { objects.push(body); return objects.length; };
  const catalog = add('');
  const pagesObj = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids: number[] = [];
  for (const p of pages) {
    const ops: string[] = [];
    for (const r of p.rects ?? []) ops.push(`${rgb(r.color)} rg ${r.x.toFixed(2)} ${r.y.toFixed(2)} ${r.w.toFixed(2)} ${r.h.toFixed(2)} re f`);
    ops.push('0.5 w', `${rgb(LINE)} RG`);
    for (const l of p.lines) ops.push(`${l.x1.toFixed(2)} ${l.y1.toFixed(2)} m ${l.x2.toFixed(2)} ${l.y2.toFixed(2)} l S`);
    for (const t of p.texts) {
      const size = t.size ?? 10;
      const x = t.align === 'right' ? t.x - textWidth(t.text, size) : t.x;
      ops.push(`BT ${rgb(t.color ?? INK)} rg /${t.bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${t.y.toFixed(2)} Td ${pdfString(t.text)} Tj ET`);
    }
    const stream = ops.join('\n');
    const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${pdfString(title)} /Producer (Navirack Cloud console) >>`);

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export interface InvoiceDoc {
  number: string; status: string; issued_at: Date | null; due_at: Date | null; paid_at: Date | null; currency: string; total_cents: number;
  period_start: Date | null; period_end: Date | null;
  seller: { name: string; address: string; tax_id: string };
  buyer: { name: string; company: string | null; email: string; country: string | null };
  lines: { label: string; quantity: number; unit_cents: number; total_cents: number }[];
}

const STATUS_LABEL: Record<string, string> = { draft: t('Draft'), open: t('To pay'), paid: t('Paid'), void: t('Voided'), uncollectible: t('Uncollectible') };
const day = (d: Date | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }) : '—');
export const money = (cents: number, currency: string) => {
  const v = (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: currency === 'XOF' ? 0 : 2, maximumFractionDigits: 2 });
  return `${v} ${currency === 'USD' ? '$ US' : currency === 'XOF' ? 'F CFA' : currency}`;
};

function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > max) { if (cur) out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}

export function invoicePdf(inv: InvoiceDoc): Buffer {
  const pages: PdfPage[] = [];
  // Top band: indigo across the page with a saffron segment, as on the charter's letterhead.
  const band = (): PdfRect[] => [{ x: 0, y: 830, w: 595, h: 12, color: INDIGO }, { x: 50, y: 830, w: 64, h: 12, color: SAFFRON }];
  let page: PdfPage = { texts: [], lines: [], rects: band() };
  pages.push(page);
  const L = 50, R = 545;
  let y = 790;
  const put = (x: number, text: string, o: Partial<PdfText> = {}) => page.texts.push({ x, y, text, ...o });

  put(L, inv.seller.name || 'Navirack Cloud', { size: 16, bold: true, color: INDIGO });
  put(R, t('INVOICE {number}', { number: inv.number }), { size: 14, bold: true, align: 'right' });
  y -= 18;
  for (const l of (inv.seller.address || '').split('\n').filter(Boolean).slice(0, 4)) { put(L, l, { size: 9 }); y -= 12; }
  if (inv.seller.tax_id) { put(L, t('Tax id: {id}', { id: inv.seller.tax_id }), { size: 9 }); y -= 12; }
  y = Math.min(y, 740);
  const meta: [string, string][] = [[t('Issued on'), day(inv.issued_at)], [t('Due date'), day(inv.due_at)], [t('Status'), STATUS_LABEL[inv.status] ?? inv.status]];
  if (inv.paid_at) meta.push([t('Paid on'), day(inv.paid_at)]);
  if (inv.period_start && inv.period_end) meta.push([t('Period'), `${day(inv.period_start)} → ${day(inv.period_end)}`]);
  let my = 760;
  for (const [k, v] of meta) { page.texts.push({ x: R, y: my, text: `${k} : ${v}`, size: 9, align: 'right' }); my -= 12; }

  y -= 20;
  put(L, t('Billed to'), { size: 9, bold: true }); y -= 13;
  for (const l of [inv.buyer.company, inv.buyer.name, inv.buyer.email, inv.buyer.country].filter(Boolean) as string[]) { put(L, l, { size: 10 }); y -= 13; }

  const header = () => {
    y -= 18;
    put(L, t('Description'), { size: 9, bold: true }); put(370, t('Qty'), { size: 9, bold: true, align: 'right' });
    put(460, t('Unit price'), { size: 9, bold: true, align: 'right' }); put(R, t('Amount'), { size: 9, bold: true, align: 'right' });
    y -= 6; page.lines.push({ x1: L, y1: y, x2: R, y2: y }); y -= 14;
  };
  header();
  for (const line of inv.lines) {
    const parts = wrap(line.label, 58);
    if (y - parts.length * 12 < 90) { page = { texts: [], lines: [], rects: band() }; pages.push(page); y = 790; put(L, t('Invoice {number} (continued)', { number: inv.number }), { size: 9 }); header(); }
    put(370, String(line.quantity), { size: 10, align: 'right' });
    put(460, money(line.unit_cents, inv.currency), { size: 10, align: 'right' });
    put(R, money(line.total_cents, inv.currency), { size: 10, align: 'right' });
    for (const p of parts) { put(L, p, { size: 10 }); y -= 12; }
    y -= 4;
  }
  page.lines.push({ x1: 330, y1: y + 6, x2: R, y2: y + 6 });
  y -= 10;
  put(460, t('Total'), { size: 11, bold: true, align: 'right' }); put(R, money(inv.total_cents, inv.currency), { size: 11, bold: true, align: 'right' });
  y -= 30;
  if (inv.status === 'void') { put(L, t('This invoice was voided.'), { size: 10, bold: true }); y -= 14; }
  page.texts.push({ x: L, y: 50, text: t('{seller}, invoice {number}. Amounts in {currency}.', { seller: inv.seller.name || 'Navirack Cloud', number: inv.number, currency: inv.currency }), size: 8 });
  return buildPdf(pages, t('Invoice {number}', { number: inv.number }));
}
