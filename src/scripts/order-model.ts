// What the order view shows for each paid file, kept apart from the DOM so it can be tested with node --test.
import type { OrderFile } from './order-view.ts';

export type FileAction = { kind: 'focus' | 'original'; title: string; caption: string; href: string };

export const ORDER_COPY = {
  justPaidTitle: 'Pagamento confirmado',
  justPaidSubtitle: 'Seus clipes estão prontos para baixar.',
  laterTitle: 'Seus clipes',
  unavailable: 'Arquivo indisponível',
  helpPhone: 'No celular, o vídeo vai para Downloads ou Arquivos.',
  helpPhoneSave: 'Toque em Salvar e escolha "Salvar vídeo": o clipe vai para a galeria, pronto para postar.',
  saving: 'Preparando o vídeo…',
  saveAgain: 'Pronto. Toque de novo para salvar',
  saveAll: (n: number) => `Salvar os ${n} vídeos no celular`,
  saveAllAgain: 'Pronto. Toque de novo para salvar todos',
  saveAllFailed: 'Não deu para salvar todos de uma vez. Salve um por um abaixo.',
  keepTitle: 'Guarde o acesso aos seus clipes',
  keepBody: 'Mande o link para você mesmo: ele abre seus clipes em qualquer celular até o prazo.',
  keepWhatsApp: 'Mandar para o meu WhatsApp',
  keepCopy: 'Copiar link',
  keepCopied: 'Link copiado',
  helpDeadline: (deadline: string) => `Os links valem até ${deadline}.`,
  helpFindBefore: 'Você acha estes clipes depois em ',
  helpFindLink: 'Meus clipes',
  helpFindAfter: '.',
} as const;

/**
 * The file's downloads, the vertical (Modo Foco) first; 'unavailable' when it was removed or has no file at all.
 * `save`: the phone can put the video in its gallery through the share sheet, so the buttons say Salvar.
 */
export function fileActions(file: OrderFile, save = false): FileAction[] | 'unavailable' {
  if (file.removed) return 'unavailable';
  const verb = save ? 'Salvar' : 'Baixar';
  const actions: FileAction[] = [];
  if (file.focus) {
    actions.push({ kind: 'focus', title: `${verb} vertical · Modo Foco`, caption: 'Segue a bola. Pronto para Stories e Reels.', href: file.focus });
  }
  if (file.original) {
    actions.push({ kind: 'original', title: `${verb} original`, caption: 'Horizontal, como foi gravado.', href: file.original });
  }
  return actions.length ? actions : 'unavailable';
}

/** The item's label under the file's own (a game's clip shows its game); null when they say the same thing. */
export function cardSubtitle(itemLabel: string, fileLabel: string): string | null {
  return itemLabel && itemLabel !== fileLabel ? itemLabel : null;
}

/** The name the saved video gets: "lobos-x-leao-clipe-3-modo-foco.mp4". */
export function videoFileName(label: string, kind: 'focus' | 'original'): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'clipe'}-${kind === 'focus' ? 'modo-foco' : 'original'}.mp4`;
}

/** The order's page, the key to its downloads: the same address the Stripe receipt carries. */
export function orderLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/orders/${encodeURIComponent(code)}`;
}

/** A WhatsApp message with the order's link, for the buyer to send to themselves ("Você" in the chat list). */
export function whatsappHref(link: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`Meus clipes do Reprize: ${link}`)}`;
}

/** What "Salvar todos" saves: each clip's vertical (Modo Foco) file, else its original; removed ones are left out. */
export function saveAllTargets(items: { label: string; files: OrderFile[] }[]): { href: string; name: string }[] {
  const out: { href: string; name: string }[] = [];
  for (const item of items) {
    for (const file of item.files) {
      if (file.removed) continue;
      if (file.focus) out.push({ href: file.focus, name: videoFileName(file.label, 'focus') });
      else if (file.original) out.push({ href: file.original, name: videoFileName(file.label, 'original') });
    }
  }
  return out;
}
