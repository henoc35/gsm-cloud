import { useState } from 'react';

export interface CopyCommandProps {
  command: string;
  copy: string;
  copied: string;
}

/** Îlot interactif : bloc de commande avec bouton « Copier ». */
export function CopyCommand({ command, copy, copied }: CopyCommandProps) {
  const [done, setDone] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      /* presse-papiers indisponible : la commande reste sélectionnable */
    }
  };
  return (
    <div className="flex items-stretch overflow-hidden rounded-xl border border-white/15 bg-black/40">
      <pre className="flex-1 overflow-x-auto px-4 py-3.5 font-mono text-sm text-accent">
        <code>
          <span className="select-none text-stone-500">$ </span>
          {command}
        </code>
      </pre>
      <button
        type="button"
        onClick={onCopy}
        className="border-l border-white/15 px-4 text-sm font-medium text-white hover:bg-white/10"
      >
        <span aria-live="polite">{done ? copied : copy}</span>
      </button>
    </div>
  );
}
