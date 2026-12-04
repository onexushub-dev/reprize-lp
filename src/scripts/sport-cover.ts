/**
 * The cover of an event that has no photo, as HTML (used by the pages on the server and by their scripts when they add
 * cards): on wide screens the sport's court drawn to scale (FIBA basketball, beach tennis, tennis) in amber lines; on
 * phones, and always in the circle, the sport's own object, which reads at a small size: a basketball, a beach tennis
 * paddle (solid face with holes) with its ball, a tennis racket (strung) with its ball. Always dark. Fills its parent
 * (which must be positioned); the ground is the `.sport-cover` style in global.css.
 */
export type Sport = 'basquete' | 'beachTennis' | 'tenis';
export type CoverVariant = 'wide' | 'card' | 'circle';

const AMBER = '#ffb000';

// Each court in its own units (about 10 per metre), with room around it.
const courts: Record<Sport, { w: number; h: number; ball: [number, number, number] }> = {
  basquete: { w: 320, h: 190, ball: [188, 74, 4.6] },
  beachTennis: { w: 316, h: 188, ball: [186, 76, 4] },
  tenis: { w: 318, h: 177, ball: [188, 68, 3.4] },
};

function courtLines(sport: Sport, line: number): string {
  if (sport === 'basquete') {
    return `<rect x="20" y="20" width="280" height="150" rx="1.5"/><line x1="160" y1="20" x2="160" y2="170"/>
<circle cx="160" cy="95" r="18"/>
<rect x="20" y="70.5" width="58" height="49"/><path d="M78 77 A18 18 0 0 1 78 113"/>
<path d="M78 77 A18 18 0 0 0 78 113" stroke-dasharray="3 3"/><path d="M20 29 H49.9 A67.5 67.5 0 0 1 49.9 161 H20"/>
<line x1="32" y1="86" x2="32" y2="104"/><circle cx="35.75" cy="95" r="2.3"/>
<rect x="242" y="70.5" width="58" height="49"/><path d="M242 77 A18 18 0 0 0 242 113"/>
<path d="M242 77 A18 18 0 0 1 242 113" stroke-dasharray="3 3"/><path d="M300 29 H270.1 A67.5 67.5 0 0 0 270.1 161 H300"/>
<line x1="288" y1="86" x2="288" y2="104"/><circle cx="284.25" cy="95" r="2.3"/>`;
  }
  if (sport === 'beachTennis') {
    // The court, and the net across the middle with its posts outside the court.
    return `<rect x="30" y="30" width="256" height="128" rx="1.5" fill="${AMBER}" fill-opacity="0.05"/>
<line x1="158" y1="22" x2="158" y2="166" stroke-width="${line * 2}" stroke-opacity="0.85"/>
<line x1="161" y1="22" x2="161" y2="166" stroke-dasharray="2 3"/>
<circle cx="158" cy="22" r="2.6" fill="${AMBER}" fill-opacity="0.85"/><circle cx="158" cy="166" r="2.6" fill="${AMBER}" fill-opacity="0.85"/>`;
  }
  // Doubles court 23.77 × 10.97 m, singles lines 1.37 m in, service lines 6.40 m from the net.
  return `<rect x="28" y="28" width="261.5" height="120.7" rx="1"/>
<line x1="28" y1="43.1" x2="289.5" y2="43.1"/><line x1="28" y1="133.6" x2="289.5" y2="133.6"/>
<line x1="88.4" y1="43.1" x2="88.4" y2="133.6"/><line x1="229.1" y1="43.1" x2="229.1" y2="133.6"/>
<line x1="88.4" y1="88.35" x2="229.1" y2="88.35"/><line x1="28" y1="88.35" x2="31" y2="88.35"/>
<line x1="289.5" y1="88.35" x2="286.5" y2="88.35"/>
<line x1="158.75" y1="20" x2="158.75" y2="156.7" stroke-width="${line * 2}" stroke-opacity="0.85"/>`;
}

function object(sport: Sport): string {
  if (sport === 'basquete') {
    return `<circle cx="50" cy="50" r="38" fill="${AMBER}" fill-opacity="0.14" stroke-opacity="0.95"/>
<path d="M50 12 V88 M12 50 H88" stroke-opacity="0.8"/><path d="M24 22 Q40 50 24 78 M76 22 Q60 50 76 78" stroke-opacity="0.8"/>`;
  }
  if (sport === 'beachTennis') {
    // The holes of the paddle's face: rows of the oval, kept inside it.
    const holes: string[] = [];
    for (let y = 20; y <= 56; y += 6)
      for (let x = 32; x <= 68; x += 6) if (((x - 50) / 18) ** 2 + ((y - 38) / 22) ** 2 < 0.8) holes.push(`<circle cx="${x}" cy="${y}" r="1.7"/>`);
    return `<g transform="rotate(-32 50 50)"><ellipse cx="50" cy="38" rx="22" ry="24" fill="${AMBER}" fill-opacity="0.14"/>
<path d="M39 59 Q45 66 45 72 H55 Q55 66 61 59" fill="${AMBER}" fill-opacity="0.14"/>
<rect x="44.5" y="71" width="11" height="24" rx="3" fill="${AMBER}" fill-opacity="0.85"/>
<g fill="${AMBER}" stroke="none" fill-opacity="0.75">${holes.join('')}</g></g>
<circle cx="80" cy="22" r="8" fill="${AMBER}" stroke="none"/><path d="M73 18 Q80 23 87 18" stroke="#0b0b0b" stroke-width="1.4"/>`;
  }
  const strings: string[] = [];
  for (const d of [-14, -9, -4.5, 0, 4.5, 9, 14]) {
    const h = 24 * Math.sqrt(1 - (d / 19) ** 2);
    strings.push(`<line x1="${50 + d}" y1="${(34 - h).toFixed(2)}" x2="${50 + d}" y2="${(34 + h).toFixed(2)}"/>`);
  }
  for (const d of [-18, -12, -6, 0, 6, 12, 18]) {
    const w = 19 * Math.sqrt(1 - (d / 24) ** 2);
    strings.push(`<line x1="${(50 - w).toFixed(2)}" y1="${34 + d}" x2="${(50 + w).toFixed(2)}" y2="${34 + d}"/>`);
  }
  return `<g transform="rotate(-32 50 50)"><ellipse cx="50" cy="34" rx="20" ry="25" stroke-width="3"/>
<g stroke-width="0.9" stroke-opacity="0.55">${strings.join('')}</g>
<path d="M38 54 Q50 62 50 70 Q50 62 62 54"/><rect x="45.5" y="69" width="9" height="27" rx="3" fill="${AMBER}" fill-opacity="0.85"/></g>
<circle cx="80" cy="22" r="8" fill="${AMBER}" stroke="none"/>
<path d="M73.5 17 Q78 22 73.5 27 M86.5 17 Q82 22 86.5 27" stroke="#0b0b0b" stroke-width="1.3"/>`;
}

export function sportCoverHtml(sport: Sport, variant: CoverVariant): string {
  const court = courts[sport] ?? courts.basquete;
  const line = 1.6;
  const courtSvg =
    variant === 'circle'
      ? ''
      : `<svg viewBox="0 0 ${court.w} ${court.h}" preserveAspectRatio="xMidYMid meet" class="absolute inset-0 hidden h-full w-full sm:block">` +
        `<g fill="none" stroke="${AMBER}" stroke-opacity="0.6" stroke-width="${line}" stroke-linejoin="round">${courtLines(sport, line)}</g>` +
        `<circle cx="${court.ball[0]}" cy="${court.ball[1]}" r="${court.ball[2]}" fill="${AMBER}"/></svg>`;
  const where =
    variant === 'circle'
      ? 'inset-[14%] h-[72%] w-[72%]'
      : variant === 'card'
        ? 'top-1/2 left-1/2 h-[64%] -translate-x-1/2 -translate-y-1/2 sm:hidden'
        : 'top-1/2 -right-6 h-[78%] -translate-y-1/2 sm:hidden';
  const objectSvg =
    `<svg viewBox="0 0 100 100" class="absolute ${where}">` +
    `<g fill="none" stroke="${AMBER}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${object(sport)}</g></svg>`;
  const symbol =
    variant === 'circle'
      ? ''
      : `<img src="/brand/reprize-simbolo-fundo-escuro.svg" alt="" class="absolute opacity-80 ${
          variant === 'wide' ? 'top-7 right-8 hidden w-16 sm:block' : 'right-3 bottom-3 w-9'
        }"/>`;
  return `<div class="sport-cover absolute inset-0 overflow-hidden" aria-hidden="true">${courtSvg}${objectSvg}${symbol}</div>`;
}
