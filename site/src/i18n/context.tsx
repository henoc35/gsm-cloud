import { createContext, useContext } from 'react';
import type { Lang, PageId } from '../routes';
import type { Dict } from './fr';

export interface I18nValue {
  lang: Lang;
  page: PageId;
  t: Dict;
}

export const I18nContext = createContext<I18nValue | null>(null);

export function useI18n(): I18nValue {
  const v = useContext(I18nContext);
  if (!v) throw new Error('I18nContext manquant');
  return v;
}
