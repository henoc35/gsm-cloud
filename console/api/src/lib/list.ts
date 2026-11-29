import { z } from 'zod';

/** Common list query: ?q=&status=&page=1&per_page=25&sort=field&order=asc|desc */
export const listQuery = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  per_page: z.coerce.number().int().min(1).max(200).default(25),
  sort: z.string().max(40).optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
});
export type ListQuery = z.infer<typeof listQuery>;

/** Builds a parameterised WHERE clause. Values go to params; only fixed SQL fragments are concatenated. */
export class Where {
  parts: string[] = [];
  params: unknown[] = [];
  add(sqlWithPlaceholder: string, ...values: unknown[]) {
    let s = sqlWithPlaceholder;
    for (const v of values) { this.params.push(v); s = s.replace('?', `$${this.params.length}`); }
    this.parts.push(s);
    return this;
  }
  get sql() { return this.parts.length ? `WHERE ${this.parts.join(' AND ')}` : ''; }
  next() { return `$${this.params.length + 1}`; }
}

/** ORDER BY from a whitelist (column expressions), falling back to the default. */
export function orderBy(q: ListQuery, allowed: Record<string, string>, dflt: string): string {
  const col = (q.sort && allowed[q.sort]) || allowed[dflt];
  return `ORDER BY ${col} ${q.order === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, id DESC`;
}

export function page<T>(items: T[], total: number, q: ListQuery) {
  return { items, total, page: q.page, per_page: q.per_page };
}

export const limitOffset = (q: ListQuery, w: Where) => {
  w.params.push(q.per_page, (q.page - 1) * q.per_page);
  return `LIMIT $${w.params.length - 1} OFFSET $${w.params.length}`;
};
