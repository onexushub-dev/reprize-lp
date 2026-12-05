// The order's downloads and state messages, shared by the order page (/orders/<code>) and the event panel.
// Everything from the answer (event names, labels, URLs) comes from the database: the DOM is built with
// textContent and attributes, never with innerHTML.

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

function downloadButton(label: string, href: string): HTMLAnchorElement {
  const link = el('a', 'border-line hover:border-amber rounded-full border px-4 py-2 text-sm font-bold', label);
  link.href = href;
  link.setAttribute('download', '');
  link.rel = 'noopener noreferrer';
  return link;
}

export function renderOrder(root: HTMLElement, answer: OrderAnswer, context: OrderContext = {}): void {
  const nodes: HTMLElement[] = [];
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
      const head = el('div', '');
      head.append(el('h2', 'text-2xl font-extrabold', 'Seus clipes'));
      head.append(el('p', 'text-muted mt-1 text-sm', `Baixe até ${formatDeadline(answer.downloadUntil)}`));
      nodes.push(head);
      for (const item of answer.items) {
        const card = el('section', 'border-line bg-surface rounded-3xl border p-5');
        card.append(el('h3', 'text-lg font-extrabold', item.label));
        const list = el('ul', 'mt-3 flex flex-col gap-3');
        for (const file of item.files) {
          const row = el('li', 'flex flex-wrap items-center justify-between gap-3');
          row.append(el('span', 'text-sm font-semibold', file.label));
          if (file.removed || (!file.original && !file.focus)) {
            row.append(el('span', 'text-muted text-sm', 'Arquivo removido'));
          } else {
            const actions = el('div', 'flex gap-2');
            if (file.original) actions.append(downloadButton('Original', file.original));
            if (file.focus) actions.append(downloadButton('Modo Foco', file.focus));
            row.append(actions);
          }
          list.append(row);
        }
        card.append(list);
        nodes.push(card);
      }
      break;
    }
    default:
      nodes.push(message('Pedido não encontrado. Confira o link no recibo do Stripe.'));
  }
  root.replaceChildren(...nodes);
}
