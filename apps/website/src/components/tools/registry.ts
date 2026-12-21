import { m } from '@/paraglide/messages';
import {
  Gauge,
  Grid3x3,
  HeartPulse,
  Mountain,
  Spline,
  Timer,
  TrendingUp,
} from 'lucide-react';

/** The calculators, in the order the hub lists them. */
export const TOOLS = [
  {
    slug: 'vma',
    /** Glossary terms and plans worth opening after the result. */
    related: ['/learn/vma', '/learn/vdot', '/training-plans/running'],
    icon: Gauge,
    color: 'text-sky-strong bg-sky/15',
    name: () => m.tools_vma_name(),
    coach: () => m.tools_vma_coach(),
    card: () => m.tools_vma_card(),
    next: () => m.tools_vma_next(),
  },
  {
    slug: 'vma-pace-table',
    related: ['/tools/vma', '/learn/vma', '/training-plans/running'],
    icon: Grid3x3,
    color: 'text-orchid-strong bg-orchid/15',
    name: () => m.tools_vmatable_name(),
    coach: () => m.tools_vmatable_coach(),
    card: () => m.tools_vmatable_card(),
    next: () => m.tools_vmatable_next(),
  },
  {
    slug: 'heart-rate-zones',
    related: [
      '/learn/heart-rate-reserve',
      '/learn/zone-2',
      '/learn/polarized-training',
    ],
    icon: HeartPulse,
    color: 'text-coral-strong bg-coral/15',
    name: () => m.tools_hr_name(),
    coach: () => m.tools_hr_coach(),
    card: () => m.tools_hr_card(),
    next: () => m.tools_hr_next(),
  },
  {
    slug: 'race-predictor',
    related: [
      '/learn/vdot',
      '/learn/critical-speed',
      '/training-plans/running',
    ],
    icon: TrendingUp,
    color: 'text-orchid-strong bg-orchid/15',
    name: () => m.tools_rp_name(),
    coach: () => m.tools_rp_coach(),
    card: () => m.tools_rp_card(),
    next: () => m.tools_rp_next(),
  },
  {
    slug: 'pace-calculator',
    related: [
      '/learn/negative-split',
      '/learn/vdot',
      '/training-plans/running',
    ],
    icon: Timer,
    color: 'text-mint-strong bg-mint/20',
    name: () => m.tools_pace_name(),
    coach: () => m.tools_pace_coach(),
    card: () => m.tools_pace_card(),
    next: () => m.tools_pace_next(),
  },
  {
    slug: 'trail-time-estimator',
    related: [],
    icon: Mountain,
    color: 'text-coral-strong bg-coral/15',
    name: () => m.tools_trail_name(),
    coach: () => m.tools_trail_coach(),
    card: () => m.tools_trail_card(),
    next: () => m.tools_trail_next(),
  },
  {
    slug: 'grade-adjusted-pace',
    related: [],
    icon: Spline,
    color: 'text-sky-strong bg-sky/15',
    name: () => m.tools_gap_name(),
    coach: () => m.tools_gap_coach(),
    card: () => m.tools_gap_card(),
    next: () => m.tools_gap_next(),
  },
] as const;

export type ToolSlug = (typeof TOOLS)[number]['slug'];
