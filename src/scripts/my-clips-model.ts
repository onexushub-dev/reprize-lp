// What Meus clipes (/my-clips) shows for each stored order, kept apart from the DOM so it can be tested with node --test.
import { stateLabel, type BuyerOrder } from './buyer-store.ts';

export const MY_CLIPS_COPY = {
  you: 'Você: ',
  signOut: 'Não é você? Sair',
  untitled: 'Pedido',
  empty: 'Os clipes que você comprar neste aparelho aparecem aqui.',
  loadFailed: 'Não foi possível carregar o pedido agora. Tente de novo em instantes.',
  otherDeviceTitle: 'Comprou em outro aparelho?',
  otherDeviceText:
    'Procure no seu e-mail o recibo da Reprize, enviado pelo Stripe. O link dos seus clipes está nele. Abra o link neste aparelho e a compra aparece aqui.',
  gmailLabel: 'Abrir o Gmail',
  gmailHref: 'https://mail.google.com/mail/u/0/#search/from%3Astripe.com+Reprize',
} as const;

export type Row = {
  title: string;
  /** `2 clipes · comprado em 05/12`, the parts that are known. */
  meta: string;
  label: ReturnType<typeof stateLabel>;
  /** The green badge (and the deadline) only for an order still paid. */
  paid: boolean;
  deadline: string | null;
};

/** dd, mm, hh, mi of a date in São Paulo time; null when it is not a date. */
function saoPaulo(iso: string): Record<'day' | 'month' | 'hour' | 'minute', string> | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return { day: parts.day, month: parts.month, hour: parts.hour, minute: parts.minute };
}

export function clipCountText(count: number | null): string | null {
  if (count === null) return null;
  return count === 1 ? '1 clipe' : `${count} clipes`;
}

export function boughtOn(iso: string): string | null {
  const p = saoPaulo(iso);
  return p ? `comprado em ${p.day}/${p.month}` : null;
}

function deadlineText(iso: string | null): string | null {
  const p = iso ? saoPaulo(iso) : null;
  return p ? `Baixe até ${p.day}/${p.month} às ${p.hour}:${p.minute}` : null;
}

export function rowModel(order: BuyerOrder, now: Date): Row {
  const label = stateLabel(order, now);
  const paid = label === 'Pago';
  return {
    title: order.eventName || MY_CLIPS_COPY.untitled,
    meta: [clipCountText(order.clipCount), boughtOn(order.savedAt)].filter(Boolean).join(' · '),
    label,
    paid,
    deadline: paid ? deadlineText(order.downloadUntil) : null,
  };
}

/** The order that starts open: the newest one still Pago. */
export function openOrderCode(orders: BuyerOrder[], now: Date): string | null {
  const newest = orders
    .filter((o) => stateLabel(o, now) === 'Pago')
    .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))[0];
  return newest?.code ?? null;
}

/** Orders still waiting for payment: asked again on load, so a finished or abandoned checkout shows as it is. */
export function pendingCodes(orders: BuyerOrder[]): string[] {
  return orders.filter((o) => o.state === 'pending').map((o) => o.code);
}
