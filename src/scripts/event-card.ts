/**
 * An event's card on the events home, as HTML: the server draws the first page with it and the page's script the next
 * ones as the visitor scrolls, so both look the same.
 */
import { sportCoverHtml, type Sport } from './sport-cover';

export type CardEvent = {
  slug: string;
  name: string;
  sport: Sport;
  starts_on: string | null;
  ends_on: string | null;
  venue: string | null;
  city: string | null;
  uf: string | null;
  organizer: { name?: string } | null;
  clips: number;
  phase: 'live' | 'soon' | 'past';
  /** The cover's address, or null for the drawn one. */
  cover: string | null;
  /** The organization's logo address, or null. */
  logo?: string | null;
};

const sportName: Record<Sport, string> = { basquete: 'Basquete', beachTennis: 'Beach tennis', tenis: 'Tênis' };

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// "04 dez 2026 (Sex)"; a span of days reads "03 a 06 dez 2026".
function parts(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('pt-BR', { ...o, timeZone: 'UTC' }).replace('.', '');
  const wd = f({ weekday: 'short' });
  return { day: f({ day: '2-digit' }), month: f({ month: 'short' }), year: f({ year: 'numeric' }), wd: wd[0]!.toUpperCase() + wd.slice(1) };
}

export function whenText(e: Pick<CardEvent, 'starts_on' | 'ends_on'>): string {
  if (!e.starts_on) return '';
  const a = parts(e.starts_on);
  if (!e.ends_on || e.ends_on === e.starts_on) return `${a.day} ${a.month} ${a.year} (${a.wd})`;
  const b = parts(e.ends_on);
  return a.month === b.month && a.year === b.year ? `${a.day} a ${b.day} ${b.month} ${b.year}` : `${a.day} ${a.month} a ${b.day} ${b.month} ${b.year}`;
}

export const whereText = (e: Pick<CardEvent, 'venue' | 'city' | 'uf'>) =>
  [e.venue, e.city && e.uf ? `${e.city} – ${e.uf}` : (e.city ?? e.uf)].filter(Boolean).join(' · ');

const pin =
  '<svg viewBox="0 0 24 24" class="mt-0.5 size-4 flex-none" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
const clock =
  '<svg viewBox="0 0 24 24" class="mt-0.5 size-4 flex-none" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

export function eventCardHtml(e: CardEvent): string {
  const tag =
    e.phase === 'live'
      ? '<span class="bg-rec absolute top-3 right-3 rounded-full px-2.5 py-1 text-xs font-extrabold text-white uppercase">Ao vivo</span>'
      : e.phase === 'soon'
        ? '<span class="absolute top-3 right-3 rounded-full bg-white px-2.5 py-1 text-xs font-extrabold text-[#0a0a0a] uppercase">Em breve</span>'
        : '';
  const cover = e.cover
    ? // The cover is 3:1 (the event page's top): whole here, over a blurred copy of itself that fills the card.
      `<img src="${esc(e.cover)}" alt="" aria-hidden="true" loading="lazy" decoding="async" class="absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-xl"/>
<img src="${esc(e.cover)}" alt="" loading="lazy" decoding="async" class="relative h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"/>`
    : sportCoverHtml(e.sport, 'card');
  const where = whereText(e);
  const when = whenText(e);
  return `<li class="event-card-in"><a href="/eventos/${esc(e.slug)}" class="group border-line bg-surface hover:border-amber flex h-full flex-col overflow-hidden rounded-3xl border transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-xl hover:shadow-black/30">
<span class="relative block aspect-[16/9] overflow-hidden bg-black">${cover}
<span class="absolute top-3 left-3 rounded-full bg-black/65 px-2.5 py-1 text-xs font-bold text-white">${sportName[e.sport] ?? ''}</span>${tag}</span>
<span class="flex flex-1 flex-col gap-2 p-4">
<span class="font-display line-clamp-2 text-2xl leading-none font-extrabold uppercase">${esc(e.name)}</span>
${where ? `<span class="text-muted flex gap-2 text-sm">${pin}<span>${esc(where)}</span></span>` : ''}
${when ? `<span class="text-muted flex gap-2 text-sm">${clock}<span>${esc(when)}</span></span>` : ''}
<span class="border-line mt-auto flex items-center justify-between gap-2 border-t pt-3 text-sm">
<span class="flex min-w-0 items-center gap-2">${e.logo ? `<img src="${esc(e.logo)}" alt="" loading="lazy" decoding="async" class="size-6 flex-none rounded-full bg-white object-cover"/>` : ''}<span class="truncate">${esc(e.organizer?.name ?? '')}</span></span>
${e.clips > 0 ? `<span class="text-amber flex-none font-extrabold">${e.clips === 1 ? '1 clipe' : `${e.clips.toLocaleString('pt-BR')} clipes`}</span>` : ''}
</span></span></a></li>`;
}
