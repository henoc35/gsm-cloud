import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { get, qs, type Page } from './api';

/**
 * List state kept in the URL (shareable, survives reload): q, filters, page, sort, order.
 * Fetches `${path}?q=&…&page=&per_page=&sort=&order=` (CONTRACT.md § Lists).
 */
export function useList<T>(key: string, path: string, opts: {
  filters?: string[]; perPage?: number; sort?: string; order?: 'asc' | 'desc';
  /** Sort fields the API refuses in the current state (e.g. MRR without a currency): ignored instead of sent. */
  blockedSorts?: string[];
} = {}) {
  const [sp, setSp] = useSearchParams();
  const perPage = opts.perPage ?? 25;
  const page = Math.max(1, Number(sp.get('page') ?? 1) || 1);
  const wanted = sp.get('sort') ?? opts.sort ?? '';
  const sort = opts.blockedSorts?.includes(wanted) ? (opts.sort ?? '') : wanted;
  const order = (sp.get('order') as 'asc' | 'desc' | null) ?? opts.order ?? 'desc';
  const params: Record<string, string> = {};
  for (const f of ['q', ...(opts.filters ?? [])]) params[f] = sp.get(f) ?? '';
  const query = useQuery<Page<T>>({
    queryKey: [key, params, page, sort, order],
    queryFn: async () => {
      const d = await get<Page<T> | T[]>(`${path}${qs({ ...params, page, per_page: perPage, sort, order: sort ? order : '' })}`);
      return Array.isArray(d) ? { items: d, total: d.length, page: 1, per_page: d.length || perPage } : d;
    },
    placeholderData: keepPreviousData,
  });
  const set = (patch: Record<string, string | number | null>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) { if (v === '' || v == null) next.delete(k); else next.set(k, String(v)); }
    if (!('page' in patch)) next.delete('page');
    setSp(next, { replace: true });
  };
  const onSort = (field: string) => set({ sort: field, order: sort === field && order === 'desc' ? 'asc' : 'desc' });
  return { query, params, page, perPage, sort, order, set, onSort };
}
