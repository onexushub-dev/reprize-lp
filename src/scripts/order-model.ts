// What the order view shows for each paid file, kept apart from the DOM so it can be tested with node --test.
import type { OrderFile } from './order-view.ts';

export type FileAction = { kind: 'focus' | 'original'; title: string; caption: string; href: string };

export const ORDER_COPY = {
  justPaidTitle: 'Pagamento confirmado',
  justPaidSubtitle: 'Seus clipes estão prontos para baixar.',
  laterTitle: 'Seus clipes',
  unavailable: 'Arquivo indisponível',
  helpPhone: 'No celular, o vídeo vai para Downloads ou Arquivos.',
  helpDeadline: (deadline: string) => `Os links valem até ${deadline}.`,
  helpFindBefore: 'Você acha estes clipes depois em ',
  helpFindLink: 'Meus clipes',
  helpFindAfter: '.',
} as const;

/** The file's downloads, the vertical (Modo Foco) first; 'unavailable' when it was removed or has no file at all. */
export function fileActions(file: OrderFile): FileAction[] | 'unavailable' {
  if (file.removed) return 'unavailable';
  const actions: FileAction[] = [];
  if (file.focus) {
    actions.push({ kind: 'focus', title: 'Baixar vertical · Modo Foco', caption: 'Segue a bola. Pronto para Stories e Reels.', href: file.focus });
  }
  if (file.original) {
    actions.push({ kind: 'original', title: 'Baixar original', caption: 'Horizontal, como foi gravado.', href: file.original });
  }
  return actions.length ? actions : 'unavailable';
}

/** The item's label under the file's own (a game's clip shows its game); null when they say the same thing. */
export function cardSubtitle(itemLabel: string, fileLabel: string): string | null {
  return itemLabel && itemLabel !== fileLabel ? itemLabel : null;
}
