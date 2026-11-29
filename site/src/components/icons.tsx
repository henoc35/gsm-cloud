import {
  Activity, Archive, Boxes, Eye, Fingerprint, GitBranch, Globe, KeyRound, Layers, Lock, Mail,
  Network, RotateCcw, Server, ShieldCheck, Store, Feather, Code2, Building2, Palette, Plug, ServerCog,
  Container, LifeBuoy, LayoutGrid, Database, Earth, BadgeCheck, type LucideIcon,
} from 'lucide-react';

/** Icône associée à chaque groupe / principe (clé = id dans les dictionnaires). */
export const icons: Record<string, LucideIcon> = {
  sites: Layers,
  runtimes: Code2,
  deploy: GitBranch,
  wordpress: Boxes,
  security: ShieldCheck,
  backups: Archive,
  monitoring: Activity,
  mail: Mail,
  dns: Globe,
  resellers: Store,
  access: KeyRound,
  platform: Network,
  isolation: Server,
  reversible: RotateCcw,
  privilege: Lock,
  secrets: Eye,
  auth: Fingerprint,
  detect: ShieldCheck,
  audit: Archive,
  light: Feather,
  // Page « Hébergeurs »
  license: Building2,
  whitelabel: Palette,
  provisioning: Plug,
  servers: ServerCog,
  isolated: Container,
  updates: RotateCcw,
  support: LifeBuoy,
  density: LayoutGrid,
  storage: Database,
  regions: Earth,
  signed: BadgeCheck,
};

export function IconFor({ id, className = 'h-5 w-5' }: { id: string; className?: string }) {
  const I = icons[id] ?? Layers;
  return <I className={className} aria-hidden="true" />;
}
