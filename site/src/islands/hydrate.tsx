import { hydrateRoot } from 'react-dom/client';
import { islands } from './registry';

export function hydrateIslands(): void {
  document.querySelectorAll<HTMLElement>('[data-island]').forEach((el) => {
    const Comp = islands[el.dataset.island ?? ''];
    if (!Comp) return;
    const props = JSON.parse(el.dataset.props ?? '{}');
    hydrateRoot(el, <Comp {...props} />);
  });
}
