import {
  Activity, Archive, Boxes, Eye, Fingerprint, GitBranch, Globe, KeyRound, Layers, Lock, Mail,
  Network, RotateCcw, Server, ShieldCheck, Store, Feather, Code2, type LucideIcon,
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
};

export function IconFor({ id, className = 'h-5 w-5' }: { id: string; className?: string }) {
  const I = icons[id] ?? Layers;
  return <I className={className} aria-hidden="true" />;
}
