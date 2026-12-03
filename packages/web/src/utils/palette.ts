export interface BranchAccent {
  dot: string;
  headerTextLight: string;
  headerTextDark: string;
  svgFillIdle: string;
  svgFillChosen: string;
  svgStroke: string;
  svgBadgeBg: string;
  activeCardLight: string;
  activeCardDark: string;
  idleCardLight: string;
  idleCardDark: string;
  accentTextLight: string;
  accentTextDark: string;
  btnActive: string;
}

const BRANCH_PALETTE: BranchAccent[] = [
  // 0: Indigo (Alice)
  {
    dot: 'bg-indigo-600',
    headerTextLight: 'text-indigo-700',
    headerTextDark: 'text-indigo-300',
    svgFillIdle: 'rgba(79, 70, 229, 0.10)',
    svgFillChosen: 'rgba(79, 70, 229, 0.06)',
    svgStroke: '#4338ca',
    svgBadgeBg: '#3730a3',
    activeCardLight: 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/20',
    activeCardDark: 'border-indigo-400 bg-indigo-950/35 ring-1 ring-indigo-400/25',
    idleCardLight: 'border-stone-200 bg-white hover:border-indigo-300',
    idleCardDark: 'border-stone-800 bg-stone-900/70 hover:border-indigo-500/50',
    accentTextLight: 'text-indigo-700',
    accentTextDark: 'text-indigo-300',
    btnActive: 'bg-indigo-600 text-white',
  },
  // 1: Teal (Bob)
  {
    dot: 'bg-teal-600',
    headerTextLight: 'text-teal-700',
    headerTextDark: 'text-teal-300',
    svgFillIdle: 'rgba(13, 148, 136, 0.11)',
    svgFillChosen: 'rgba(13, 148, 136, 0.07)',
    svgStroke: '#0f766e',
    svgBadgeBg: '#115e59',
    activeCardLight: 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/20',
    activeCardDark: 'border-teal-400 bg-teal-950/35 ring-1 ring-teal-400/25',
    idleCardLight: 'border-stone-200 bg-white hover:border-teal-300',
    idleCardDark: 'border-stone-800 bg-stone-900/70 hover:border-teal-500/50',
    accentTextLight: 'text-teal-700',
    accentTextDark: 'text-teal-300',
    btnActive: 'bg-teal-600 text-white',
  },
  // 2: Rose (3rd collaborator)
  {
    dot: 'bg-rose-600',
    headerTextLight: 'text-rose-700',
    headerTextDark: 'text-rose-300',
    svgFillIdle: 'rgba(225, 29, 72, 0.10)',
    svgFillChosen: 'rgba(225, 29, 72, 0.06)',
    svgStroke: '#be123c',
    svgBadgeBg: '#9f1239',
    activeCardLight: 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-500/20',
    activeCardDark: 'border-rose-400 bg-rose-950/35 ring-1 ring-rose-400/25',
    idleCardLight: 'border-stone-200 bg-white hover:border-rose-300',
    idleCardDark: 'border-stone-800 bg-stone-900/70 hover:border-rose-500/50',
    accentTextLight: 'text-rose-700',
    accentTextDark: 'text-rose-300',
    btnActive: 'bg-rose-600 text-white',
  },
  // 3: Violet (4th collaborator)
  {
    dot: 'bg-violet-600',
    headerTextLight: 'text-violet-700',
    headerTextDark: 'text-violet-300',
    svgFillIdle: 'rgba(124, 58, 237, 0.10)',
    svgFillChosen: 'rgba(124, 58, 237, 0.06)',
    svgStroke: '#6d28d9',
    svgBadgeBg: '#5b21b6',
    activeCardLight: 'border-violet-500 bg-violet-50/70 ring-1 ring-violet-500/20',
    activeCardDark: 'border-violet-400 bg-violet-950/35 ring-1 ring-violet-400/25',
    idleCardLight: 'border-stone-200 bg-white hover:border-violet-300',
    idleCardDark: 'border-stone-800 bg-stone-900/70 hover:border-violet-500/50',
    accentTextLight: 'text-violet-700',
    accentTextDark: 'text-violet-300',
    btnActive: 'bg-violet-600 text-white',
  },
  // 4: Sky (5th collaborator)
  {
    dot: 'bg-sky-600',
    headerTextLight: 'text-sky-700',
    headerTextDark: 'text-sky-300',
    svgFillIdle: 'rgba(2, 132, 199, 0.10)',
    svgFillChosen: 'rgba(2, 132, 199, 0.06)',
    svgStroke: '#0369a1',
    svgBadgeBg: '#075985',
    activeCardLight: 'border-sky-500 bg-sky-50/70 ring-1 ring-sky-500/20',
    activeCardDark: 'border-sky-400 bg-sky-950/35 ring-1 ring-sky-400/25',
    idleCardLight: 'border-stone-200 bg-white hover:border-sky-300',
    idleCardDark: 'border-stone-800 bg-stone-900/70 hover:border-sky-500/50',
    accentTextLight: 'text-sky-700',
    accentTextDark: 'text-sky-300',
    btnActive: 'bg-sky-600 text-white',
  },
];

export const BASE_ACCENT: BranchAccent = {
  dot: 'bg-stone-500',
  headerTextLight: 'text-stone-600',
  headerTextDark: 'text-stone-400',
  svgFillIdle: 'rgba(120, 113, 108, 0.09)',
  svgFillChosen: 'rgba(120, 113, 108, 0.07)',
  svgStroke: '#57534e',
  svgBadgeBg: '#44403c',
  activeCardLight: 'border-stone-500 bg-stone-100/90 ring-1 ring-stone-500/20',
  activeCardDark: 'border-stone-400 bg-stone-800/70 ring-1 ring-stone-400/20',
  idleCardLight: 'border-stone-200 bg-white hover:border-stone-300',
  idleCardDark: 'border-stone-800 bg-stone-900/60 hover:border-stone-600',
  accentTextLight: 'text-stone-500',
  accentTextDark: 'text-stone-400',
  btnActive: 'bg-stone-800 text-white',
};

export function getBranchAccent(branchIndex: number): BranchAccent {
  return BRANCH_PALETTE[Math.max(0, branchIndex) % BRANCH_PALETTE.length];
}
