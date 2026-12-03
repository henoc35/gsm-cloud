import { islands } from '../islands/registry';

/** Server render of an island: the HTML is prerendered, props are serialised for hydration. */
export function Island<P extends object>({ name, props, className }: { name: keyof typeof islands & string; props: P; className?: string }) {
  const Comp = islands[name];
  return (
    <div data-island={name} data-props={JSON.stringify(props)} className={className}>
      <Comp {...props} />
    </div>
  );
}
