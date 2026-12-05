// The order's downloads and state messages, shared by the order page (/orders/<code>) and the event panel.
// Everything from the answer (event names, labels, URLs) comes from the database: the DOM is built with
// textContent and attributes, never with innerHTML.
import { ORDER_COPY, cardSubtitle, fileActions, type FileAction } from './order-model.ts';

// Copy of the backend's OrderAnswer (supabase/functions/order/view.ts).
export type OrderFile = { label: string; original: string | null; focus: string | null; removed: boolean; cover: string | null };
export type OrderAnswer =
  | { state: 'not_found' | 'pending' | 'expired' | 'refunded' }
  | { state: 'ended'; email: string; event: { name: string; slug: string }; downloadUntil: string }
  | {
      state: 'paid';
      email: string;
      event: { name: string; slug: string };
      downloadUntil: string;
      items: { label: string; files: OrderFile[] }[];
    };

export interface OrderContext {
  /** The event the caller knows (the event panel): `expired` and `pending` answers carry none. */
  eventSlug?: string;
  /** The payment was just confirmed on this screen: the header says so and takes the focus. */
  justPaid?: boolean;
  /** Shown inside Meus clipes: leave out the help line that points to Meus clipes. */
  hideMyClipsHint?: boolean;
}

/** dd/mm/aaaa às hh:mm in São Paulo time. */
export function formatDeadline(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.day}/${parts.month}/${parts.year} às ${parts.hour}:${parts.minute}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function eventLink(slug: string): HTMLAnchorElement {
  const link = el('a', 'text-amber mt-4 inline-block font-bold underline', 'Ver o evento');
  link.href = `/eventos/${encodeURIComponent(slug)}`;
  // On the order page the address holds the code: it never goes out as a referrer.
  link.rel = 'noreferrer';
  return link;
}

function message(title: string, body?: string, eventSlug?: string): HTMLElement {
  const box = el('div', 'border-line bg-surface rounded-3xl border p-6');
  box.append(el('h2', 'text-xl font-extrabold', title));
  if (body) box.append(el('p', 'text-muted mt-2 text-sm leading-6', body));
  if (eventSlug) box.append(eventLink(eventSlug));
  return box;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

// Icon outlines (24×24, stroked), drawn with createElementNS: never parsed from a string.
const ICONS = {
  download: [['path', { d: 'M12 3v12' }], ['path', { d: 'm7 10 5 5 5-5' }], ['path', { d: 'M5 21h14' }]],
  check: [['path', { d: 'm5 12.5 4.5 4.5L19 7.5' }]],
  phone: [['rect', { x: '6', y: '2.5', width: '12', height: '19', rx: '2.5' }], ['path', { d: 'M11 18h2' }]],
  clock: [['circle', { cx: '12', cy: '12', r: '9' }], ['path', { d: 'M12 7v5l3 2' }]],
  folder: [['path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }]],
} satisfies Record<string, [string, Record<string, string>][]>;

function icon(name: keyof typeof ICONS, className: string, strokeWidth = '2'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24',
    class: className,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': strokeWidth,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  })) {
    svg.setAttribute(key, value);
  }
  for (const [tag, attributes] of ICONS[name]) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg;
}

function downloadLink(action: FileAction): HTMLAnchorElement {
  const focus = action.kind === 'focus';
  const link = el(
    'a',
    focus
      ? 'bg-amber text-ink flex min-h-[52px] cursor-pointer items-center gap-3 rounded-2xl px-4 py-2.5 transition-[filter] hover:brightness-110'
      : 'border-line hover:border-amber flex min-h-[52px] cursor-pointer items-center gap-3 rounded-2xl border px-4 py-2.5 transition-colors',
  );
  link.href = action.href;
  link.setAttribute('download', '');
  link.rel = 'noopener noreferrer';
  const text = el('span', 'flex flex-col text-left leading-tight');
  text.append(el('span', 'text-[15px] font-extrabold', action.title), el('span', `${focus ? 'text-ink/75' : 'text-muted'} text-sm font-semibold`, action.caption));
  link.append(icon('download', 'size-5 shrink-0', '2.2'), text);
  return link;
}

function fileCard(itemLabel: string, file: OrderFile): HTMLElement {
  const card = el('article', 'border-line bg-surface overflow-hidden rounded-3xl border');
  const top = el('div', 'flex items-center gap-3 p-4');
  const thumb = el('div', 'bg-line relative h-[72px] w-[54px] shrink-0 overflow-hidden rounded-xl');
  // The guard on the answer checks only its state: a missing cover counts as none.
  if (file.cover) {
    const img = el('img', 'size-full object-cover');
    img.src = file.cover;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    thumb.append(img);
  }
  const names = el('div', 'min-w-0');
  names.append(el('h3', 'truncate text-lg font-extrabold', file.label));
  const subtitle = cardSubtitle(itemLabel, file.label);
  if (subtitle) names.append(el('p', 'text-muted truncate text-sm', subtitle));
  top.append(thumb, names);
  card.append(top);

  const actions = fileActions(file);
  const bottom = el('div', 'flex flex-col gap-2 px-4 pb-4');
  if (actions === 'unavailable') bottom.append(el('p', 'text-muted text-sm font-semibold', ORDER_COPY.unavailable));
  else bottom.append(...actions.map(downloadLink));
  card.append(bottom);
  return card;
}

function helpItem(name: keyof typeof ICONS, ...content: (string | Node)[]): HTMLLIElement {
  const item = el('li', 'flex gap-2.5');
  const text = el('span', '');
  text.append(...content);
  item.append(icon(name, 'mt-0.5 size-4 shrink-0'), text);
  return item;
}

function helpList(downloadUntil: string, hideMyClipsHint: boolean): HTMLUListElement {
  const list = el('ul', 'border-line text-muted mt-5 flex flex-col gap-2.5 rounded-2xl border border-dashed p-4 text-sm');
  const myClips = el('a', 'text-amber font-bold underline', ORDER_COPY.helpFindLink);
  myClips.href = '/my-clips';
  // On the order page the address holds the code: it never goes out as a referrer.
  myClips.rel = 'noreferrer';
  list.append(helpItem('phone', ORDER_COPY.helpPhone), helpItem('clock', ORDER_COPY.helpDeadline(formatDeadline(downloadUntil))));
  if (!hideMyClipsHint) list.append(helpItem('folder', ORDER_COPY.helpFindBefore, myClips, ORDER_COPY.helpFindAfter));
  return list;
}

function paidHeader(justPaid: boolean): { head: HTMLElement; title: HTMLElement } {
  if (!justPaid) {
    const title = el('h2', 'text-2xl font-extrabold', ORDER_COPY.laterTitle);
    return { head: title, title };
  }
  const head = el('div', 'flex flex-col items-center gap-3 py-2 text-center');
  const badge = el('span', 'order-check-in bg-amber text-ink grid size-14 place-items-center rounded-full');
  badge.append(icon('check', 'size-7', '2.6'));
  // Focused by script to announce the payment, not a control: no focus ring.
  const title = el('h2', 'text-2xl leading-tight font-extrabold uppercase outline-none', ORDER_COPY.justPaidTitle);
  title.tabIndex = -1;
  head.append(badge, title, el('p', 'text-muted text-[15px]', ORDER_COPY.justPaidSubtitle));
  return { head, title };
}

export function renderOrder(root: HTMLElement, answer: OrderAnswer, context: OrderContext = {}): void {
  const nodes: HTMLElement[] = [];
  let focusTarget: HTMLElement | null = null;
  switch (answer.state) {
    case 'pending':
      nodes.push(message('Aguardando o pagamento.', 'Assim que o Pix ou o cartão for confirmado, seus clipes aparecem aqui.'));
      break;
    case 'refunded':
      nodes.push(message('Este pedido foi reembolsado.'));
      break;
    case 'expired':
      nodes.push(message('O pagamento não foi concluído. Os clipes continuam na página do evento.', undefined, context.eventSlug));
      break;
    case 'ended':
      nodes.push(message(`O prazo para baixar terminou em ${formatDeadline(answer.downloadUntil)}.`, undefined, answer.event.slug));
      break;
    case 'paid': {
      const header = paidHeader(Boolean(context.justPaid));
      nodes.push(header.head);
      const cards = el('div', 'mt-5 flex flex-col gap-4');
      for (const item of answer.items) for (const file of item.files) cards.append(fileCard(item.label, file));
      nodes.push(cards, helpList(answer.downloadUntil, Boolean(context.hideMyClipsHint)));
      focusTarget = context.justPaid ? header.title : null;
      break;
    }
    default:
      nodes.push(message('Pedido não encontrado. Confira o link no recibo do Stripe.'));
  }
  root.replaceChildren(...nodes);
  focusTarget?.focus();
}
