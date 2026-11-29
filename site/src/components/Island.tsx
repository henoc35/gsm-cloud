import { islands } from '../islands/registry';

/** Rendu serveur d'un îlot : le HTML est prérendu, les props sont sérialisées pour l'hydratation. */
export function Island<P extends object>({ name, props, className }: { name: keyof typeof islands & string; props: P; className?: string }) {
  const Comp = islands[name];
  return (
    <div data-island={name} data-props={JSON.stringify(props)} className={className}>
      <Comp {...props} />
    </div>
  );
}
