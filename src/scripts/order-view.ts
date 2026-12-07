// The order's downloads and state messages, shared by the order page (/orders/<code>) and the event panel.
// Everything from the answer (event names, labels, URLs) comes from the database: the DOM is built with
// textContent and attributes, never with innerHTML.
import { ORDER_COPY, cardSubtitle, fileActions, orderLink, saveAllTargets, videoFileName, whatsappHref, type FileAction } from './order-model.ts';
import { track } from './funnel.ts';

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
  /** The order's code, when the caller has it: the paid view offers to keep its link (WhatsApp, copy). */
  code?: string;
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

/**
 * Phones that can hand a video to the share sheet, where "Salvar vídeo" (iPhone) or "Salvar na galeria" (Android)
 * puts it in the photos, instead of Downloads or Files.
 */
function canSaveVideo(): boolean {
  try {
    if (typeof navigator.canShare !== 'function' || !matchMedia('(pointer: coarse)').matches) return false;
    return navigator.canShare({ files: [new File([''], 'clipe.mp4', { type: 'video/mp4' })] });
  } catch {
    return false;
  }
}

const videos = new Map<string, Promise<File>>();
function videoFile(href: string, name: string): Promise<File> {
  let job = videos.get(href);
  if (!job) {
    job = fetch(href)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.blob();
      })
      .then((b) => new File([b], name, { type: b.type || 'video/mp4' }));
    job.catch(() => videos.delete(href));
    videos.set(href, job);
  }
  return job;
}

/**
 * Saves the video through the share sheet. The file is fetched first; when that takes long, the browser may refuse
 * the sheet (it wants a fresh tap), so the button asks for one more tap with the file ready. Anything else (no
 * connection, the bucket refusing the page's fetch) falls back to the plain download.
 */
async function saveToPhone(link: HTMLAnchorElement, action: FileAction, name: string) {
  const title = link.querySelector<HTMLElement>('[data-save-title]');
  const original = action.title;
  if (link.dataset.busy) return;
  link.dataset.busy = '1';
  if (title) title.textContent = ORDER_COPY.saving;
  try {
    const file = await videoFile(action.href, name);
    try {
      await navigator.share({ files: [file] });
      track('clip_saved');
      if (title) title.textContent = original;
    } catch (e) {
      const why = (e as Error).name;
      if (why === 'AbortError') {
        if (title) title.textContent = original;
      } else if (why === 'NotAllowedError') {
        if (title) title.textContent = ORDER_COPY.saveAgain;
      } else {
        throw e;
      }
    }
  } catch {
    if (title) title.textContent = original;
    location.href = action.href;
  } finally {
    delete link.dataset.busy;
  }
}

/**
 * "Salvar os 6 vídeos no celular": every clip's vertical file (else its original) in one share sheet. As with one
 * file, a slow fetch can make the browser want a fresh tap; anything else says to save them one by one.
 */
function saveAllButton(targets: { href: string; name: string }[]): HTMLElement {
  const box = el('div', 'mt-5 flex flex-col gap-2');
  const button = el('button', 'bg-amber text-ink flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl px-5 text-base font-extrabold transition-[filter] hover:brightness-110 disabled:opacity-70');
  button.type = 'button';
  const label = el('span', '', ORDER_COPY.saveAll(targets.length));
  button.append(icon('download', 'size-5 shrink-0', '2.4'), label);
  const note = el('p', 'text-muted hidden text-center text-sm');
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    note.classList.add('hidden');
    label.textContent = ORDER_COPY.saving;
    try {
      const files = await Promise.all(targets.map((t) => videoFile(t.href, t.name)));
      try {
        await navigator.share({ files });
        track('clip_saved', { count: files.length });
        label.textContent = ORDER_COPY.saveAll(targets.length);
      } catch (e) {
        const why = (e as Error).name;
        if (why === 'AbortError') label.textContent = ORDER_COPY.saveAll(targets.length);
        else if (why === 'NotAllowedError') label.textContent = ORDER_COPY.saveAllAgain;
        else throw e;
      }
    } catch {
      label.textContent = ORDER_COPY.saveAll(targets.length);
      note.textContent = ORDER_COPY.saveAllFailed;
      note.classList.remove('hidden');
    } finally {
      button.disabled = false;
    }
  });
  box.append(button, note);
  return box;
}

/** "Guarde o acesso": the order's link to WhatsApp (the buyer sends it to themselves) or to the clipboard. */
function keepBox(code: string): HTMLElement {
  const link = orderLink(location.origin, code);
  const box = el('div', 'border-amber/40 bg-amber/10 mt-5 rounded-2xl border p-4');
  box.append(el('p', 'font-extrabold', ORDER_COPY.keepTitle), el('p', 'text-muted mt-1 text-sm leading-6', ORDER_COPY.keepBody));
  const row = el('div', 'mt-3 grid gap-2 sm:grid-cols-2');
  const wa = el('a', 'bg-paper text-ink flex min-h-12 items-center justify-center rounded-xl px-4 text-sm font-extrabold', ORDER_COPY.keepWhatsApp);
  wa.href = whatsappHref(link);
  wa.target = '_blank';
  wa.rel = 'noopener noreferrer';
  const copy = el('button', 'border-line hover:border-amber flex min-h-12 items-center justify-center rounded-xl border px-4 text-sm font-extrabold', ORDER_COPY.keepCopy);
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = ORDER_COPY.keepCopied;
      setTimeout(() => (copy.textContent = ORDER_COPY.keepCopy), 2500);
    } catch {
      // No clipboard (an old browser): the WhatsApp button still works.
    }
  });
  row.append(wa, copy);
  box.append(row);
  return box;
}

function downloadLink(action: FileAction, save = false, name = 'clipe.mp4'): HTMLAnchorElement {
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
  const titleText = el('span', 'text-[15px] font-extrabold', action.title);
  titleText.dataset.saveTitle = '';
  text.append(titleText, el('span', `${focus ? 'text-ink/75' : 'text-muted'} text-sm font-semibold`, action.caption));
  link.append(icon('download', 'size-5 shrink-0', '2.2'), text);
  if (save) {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      void saveToPhone(link, action, name);
    });
  }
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

  const save = canSaveVideo();
  const actions = fileActions(file, save);
  const bottom = el('div', 'flex flex-col gap-2 px-4 pb-4');
  if (actions === 'unavailable') bottom.append(el('p', 'text-muted text-sm font-semibold', ORDER_COPY.unavailable));
  else bottom.append(...actions.map((a) => downloadLink(a, save, videoFileName(file.label, a.kind))));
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
  list.append(helpItem('phone', canSaveVideo() ? ORDER_COPY.helpPhoneSave : ORDER_COPY.helpPhone), helpItem('clock', ORDER_COPY.helpDeadline(formatDeadline(downloadUntil))));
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
      // On a phone that saves to the gallery, all the clips in one tap first; then the way back to them.
      const targets = saveAllTargets(answer.items);
      if (canSaveVideo() && targets.length > 1) nodes.push(saveAllButton(targets));
      if (context.code) nodes.push(keepBox(context.code));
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
