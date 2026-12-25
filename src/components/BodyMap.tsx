import type { BodyArea, Level } from '../../shared/types.ts';

interface Place { label: string; side: 'left' | 'right'; x: number; y: number }

/** Where each area's point sits on the figure below, in its 360 × 480 drawing. */
export const PLACES: Record<Exclude<BodyArea, 'general'>, Place> = {
  thyroid: { label: 'Thyroid', side: 'right', x: 180, y: 91 },
  infection: { label: 'Immunity', side: 'left', x: 145, y: 126 },
  lungs: { label: 'Lungs', side: 'left', x: 162, y: 150 },
  heart: { label: 'Heart', side: 'right', x: 190, y: 152 },
  liver: { label: 'Liver', side: 'left', x: 166, y: 190 },
  sugar: { label: 'Sugar', side: 'right', x: 193, y: 200 },
  kidneys: { label: 'Kidneys', side: 'left', x: 163, y: 217 },
  digestion: { label: 'Digestion', side: 'right', x: 182, y: 230 },
  hormones: { label: 'Hormones', side: 'right', x: 180, y: 258 },
  blood: { label: 'Blood', side: 'left', x: 122, y: 240 },
  bones: { label: 'Bones', side: 'right', x: 198, y: 345 },
};

export const LEVEL_COLOR: Record<Level, string> = {
  attention: 'var(--color-bad)', borderline: 'var(--color-amber)', normal: 'var(--color-good)',
};
const LEVEL_TEXT: Record<Level, string> = { attention: 'needs attention', borderline: 'borderline', normal: 'within range' };
const BUTTON: Record<Level, string> = {
  attention: 'bg-bad-soft text-bad', borderline: 'bg-warn-soft text-warn', normal: 'bg-good-soft text-good',
};

const W = 360;
const H = 480;
const GAP = 46;
const LABEL = 94;

export type AreaLevels = Partial<Record<BodyArea, { level: Level; count: number }>>;

/** Spreads the labels of one side so that none overlap, each as close to its point as it can be. */
function spread(areas: (keyof typeof PLACES)[]) {
  const sorted = [...areas].sort((a, b) => PLACES[a].y - PLACES[b].y);
  const ys: number[] = [];
  for (const area of sorted) ys.push(Math.max(PLACES[area].y - 24, (ys.at(-1) ?? -Infinity) + GAP));
  const over = Math.max(0, (ys.at(-1) ?? 0) - (H - 24));
  return sorted.map((area, i) => ({ area, y: ys[i]! - over }));
}

/** A figure with a point for every tested area. Choosing one filters the results beside it. */
export function BodyMap({ levels, chosen, onChoose }: { levels: AreaLevels; chosen: BodyArea | null; onChoose: (area: BodyArea | null) => void }) {
  const tested = (Object.keys(PLACES) as (keyof typeof PLACES)[]).filter((a) => levels[a]);
  const labels = (['left', 'right'] as const).flatMap((side) => spread(tested.filter((a) => PLACES[a].side === side)).map((l) => ({ ...l, side })));
  const organ = (area: BodyArea) => {
    const level = levels[area]?.level;
    return {
      fill: level ? LEVEL_COLOR[level] : 'var(--color-organ)',
      opacity: chosen && chosen !== area ? 0.25 : level === 'normal' ? 0.55 : level ? 0.9 : 0.55,
      className: 'transition-opacity',
    };
  };

  return (
    <div className="relative mx-auto w-full max-w-[360px]" style={{ aspectRatio: `${W} / ${H}` }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full" aria-hidden>
        <defs>
          <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-body-top)" />
            <stop offset="1" stopColor="var(--color-body-bottom)" />
          </linearGradient>
        </defs>

        <g fill="url(#body)">
          <path d="M180 14c17 0 26 13 25 30-1 14-8 27-16 33v12c1 6 8 9 20 12 17 4 25 11 28 27l9 57 7 52c1 9 2 15-1 23-2 6-9 6-11 0-2-7-2-13-4-21l-11-47-9-36-3 36 4 44c5 30 4 57-1 84l-3 32c3 24 2 44-3 68l-3 30c0 6 7 10 8 14 1 5-20 5-22 0l-3-20-2-46-1-50-4-62-4-22h0l-4 22-4 62-1 50-2 46-3 20c-2 5-23 5-22 0 1-4 8-8 8-14l-3-30c-5-24-6-44-3-68l-3-32c-5-27-6-54-1-84l4-44-3-36-9 36-11 47c-2 8-2 14-4 21-2 6-9 6-11 0-3-8-2-14-1-23l7-52 9-57c3-16 11-23 28-27 12-3 19-6 20-12V77c-8-6-15-19-16-33-1-17 8-30 25-30Z" />
        </g>

        <path {...organ('bones')} d="M160 300h4l2 74h-4Zm36 0h4l-2 74h-4Zm-41-5a5 5 0 1 1 9 0 5 5 0 0 1-9 0Zm41 0a5 5 0 1 1 9 0 5 5 0 0 1-9 0Zm-37 83a5 5 0 1 1 9 0 5 5 0 0 1-9 0Zm33 0a5 5 0 1 1 9 0 5 5 0 0 1-9 0Z" />
        <path {...organ('blood')} fill="none" stroke={organ('blood').fill} strokeWidth="3.5" strokeLinecap="round" d="M138 132c-6 20-9 44-13 66-2 14-4 28-5 46M222 132c6 20 9 44 13 66 2 14 4 28 5 46" />
        <path {...organ('lungs')} d="M174 122c-9 1-17 14-19 29-1 9-1 16 1 20 6 1 13-1 18-5Zm12 0c9 1 17 14 19 29 1 9 1 16-1 20-6 1-13-1-18-5Z" />
        <path {...organ('heart')} stroke="var(--color-canvas)" strokeWidth="1.5" d="M190 164c-9-6-13-11-12-17 1-5 8-6 11-1 3-6 11-5 12 1 1 6-4 11-11 17Z" />
        <path {...organ('liver')} d="M152 181c9-5 24-5 34-1-3 9-13 14-22 16-7 2-12-1-13-6Z" />
        <path {...organ('sugar')} d="M180 203c6-6 17-9 26-9 3 1 2 5-1 6-8 2-13 8-20 9-5 0-7-3-5-6Z" />
        <path {...organ('kidneys')} d="M164 208c-7-1-10 5-9 11s5 9 9 7c3-2 0-5 0-9s3-8 0-9Zm32 4c7-1 10 5 9 11s-5 9-9 7c-3-2 0-5 0-9s-3-8 0-9Z" />
        <path {...organ('digestion')} fill="none" stroke={organ('digestion').fill} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" d="M171 224h18c5 0 5 7 0 7h-17c-5 0-5 7 0 7h17" />
        <path {...organ('hormones')} d="M180 266c-5-6-13-5-13-11 0-4 5-5 8-3 2 1 8 1 10 0 3-2 8-1 8 3 0 6-8 5-13 11Z" />
        <path {...organ('thyroid')} d="M180 92c-3-5-9-7-10-3s2 9 6 9c2 0 3-2 4-2s2 2 4 2c4 0 7-5 6-9s-7-2-10 3Z" />
        <path {...organ('infection')} d="m145 118 7 3c0 7-2 11-7 14-5-3-7-7-7-14Z" />

        {labels.map(({ area, y, side }) => {
          const { x, y: py } = PLACES[area];
          const edge = side === 'left' ? LABEL : W - LABEL;
          const { level } = levels[area]!;
          return (
            <g key={area} opacity={chosen && chosen !== area ? 0.25 : 1} className="transition-opacity">
              <path d={`M${edge} ${y}H${side === 'left' ? edge + 10 : edge - 10}L${x} ${py}`} fill="none" stroke={LEVEL_COLOR[level]} strokeWidth="1.5" />
              {level === 'attention' && <circle cx={x} cy={py} r="5" fill={LEVEL_COLOR[level]} className="ping" />}
              <circle cx={x} cy={py} r="5" fill={LEVEL_COLOR[level]} stroke="var(--color-canvas)" strokeWidth="2" />
            </g>
          );
        })}
      </svg>

      {labels.map(({ area, y, side }) => {
        const { level, count } = levels[area]!;
        return (
          <button
            key={area} type="button" aria-pressed={chosen === area}
            aria-label={`${PLACES[area].label}: ${count} ${count === 1 ? 'result' : 'results'}, ${LEVEL_TEXT[level]}`}
            onClick={() => onChoose(chosen === area ? null : area)}
            style={{ top: `${(y / H) * 100}%`, [side]: 0, width: `${(LABEL / W) * 100}%` }}
            className={`absolute h-8 -translate-y-1/2 rounded-full px-1 text-center sm:h-10 text-xs font-medium transition-opacity sm:text-[0.8125rem] ${BUTTON[level]} ${chosen === area ? 'ring-2 ring-current' : ''} ${chosen && chosen !== area ? 'opacity-50' : ''}`}
          >
            {PLACES[area].label}
          </button>
        );
      })}
    </div>
  );
}
