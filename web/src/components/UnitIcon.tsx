import React from 'react';
import { UnitType } from '../types/game';

interface Props {
  type: UnitType;
  size?: number;
  color?: string;
}

/**
 * Distinct WWII military silhouettes for all 12 Axis & Allies unit types.
 */
export const UnitIcon: React.FC<Props> = ({ type, size = 20, color = 'currentColor' }) => {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    style: { flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' },
  };

  switch (type) {
    case 'infantry':
      return (
        <svg {...props}>
          <circle cx="11" cy="5.5" r="2.2" fill={color} stroke="none" />
          <path d="M8.5 5.2h5" />
          <path d="M8 10.5l3-1.5 3 1.5v5h-2l.5 5h-3l.5-5H8v-5z" fill={color} stroke="none" />
          <path d="M14.5 11.5l5-4.5" strokeWidth="1.9" />
        </svg>
      );
    case 'artillery':
      return (
        <svg {...props}>
          <path d="M4 16l14-8" strokeWidth="2.4" />
          <circle cx="10" cy="16.5" r="3.5" />
          <path d="M13.5 16.5H20" />
          <path d="M10 13v7M6.5 16.5h7" strokeWidth="1.2" />
        </svg>
      );
    case 'tank':
      return (
        <svg {...props}>
          <path d="M13 8h8" strokeWidth="2.2" />
          <rect x="7" y="6.5" width="7" height="4" rx="1" fill={color} stroke="none" />
          <path d="M4 12.5h15l2 3H3l1-3z" fill={color} stroke="none" />
          <rect x="3" y="15.5" width="18" height="3.8" rx="1.9" />
          <circle cx="6.5" cy="17.4" r="0.8" fill={color} />
          <circle cx="12" cy="17.4" r="0.8" fill={color} />
          <circle cx="17.5" cy="17.4" r="0.8" fill={color} />
        </svg>
      );
    case 'aa_gun':
      return (
        <svg {...props}>
          <path d="M12 15l5.5-9" strokeWidth="2.2" />
          <path d="M12 15l3.5-9.5" strokeWidth="1.6" />
          <path d="M6 19h12l-2-4H8l-2 4z" fill={color} stroke="none" />
          <path d="M4 19h16" />
        </svg>
      );
    case 'fighter':
      return (
        <svg {...props}>
          <path d="M12 3l1.5 6.5L21 12v2l-7.5-1.2L13 18l3 2v1.5L12 20l-4 1.5V20l3-2-.5-5.2L3 14v-2l7.5-2.5L12 3z" fill={color} stroke="none" />
        </svg>
      );
    case 'bomber':
      return (
        <svg {...props}>
          <path d="M12 2.5l2 5.5 8 2.2v2.4l-8-.8-.5 5.2 4 2.2V21l-5.5-1.4L6.5 21v-1.8l4-2.2-.5-5.2-8 .8v-2.4l8-2.2 2-5.5z" fill={color} stroke="none" />
          <circle cx="7.5" cy="9.5" r="1.2" fill="#FAFAF2" stroke="none" />
          <circle cx="16.5" cy="9.5" r="1.2" fill="#FAFAF2" stroke="none" />
        </svg>
      );
    case 'transport':
      return (
        <svg {...props}>
          <path d="M3 15l2 4h14l2-4H3z" fill={color} stroke="none" />
          <rect x="6" y="10" width="5" height="5" />
          <rect x="13" y="8" width="4" height="7" />
          <path d="M2 19.5c2 0 2-1 4-1s2 1 4 1 2-1 4-1 2 1 4 1 2-1 4-1" strokeWidth="1.3" />
        </svg>
      );
    case 'submarine':
      return (
        <svg {...props}>
          <path d="M3 15c0-2.2 3.5-3.5 9-3.5s9 1.3 9 3.5c0 1.8-3.5 3-9 3s-9-1.2-9-3z" fill={color} stroke="none" />
          <path d="M10 11.5V8h3.5v3.5" fill={color} stroke="none" />
          <path d="M11.5 8V5.5h2" strokeWidth="1.6" />
        </svg>
      );
    case 'destroyer':
      return (
        <svg {...props}>
          <path d="M2.5 15.5l2 3h15l2-3H2.5z" fill={color} stroke="none" />
          <path d="M7 15.5v-3.5h3v-2h2.5v2h2.5v3.5" fill={color} stroke="none" />
          <path d="M15 13l3.5-1.5" strokeWidth="1.6" />
        </svg>
      );
    case 'cruiser':
      return (
        <svg {...props}>
          <path d="M2 15.5l2.5 3.5h15l2.5-3.5H2z" fill={color} stroke="none" />
          <path d="M6 15.5V11h3V8.5h4V11h4v4.5" fill={color} stroke="none" />
          <path d="M5 13l-2.5-1M18 13l3-1" strokeWidth="1.6" />
        </svg>
      );
    case 'carrier':
      return (
        <svg {...props}>
          <path d="M2 12h20v2.5l-2 4.5H4l-2-4.5V12z" fill={color} stroke="none" />
          <rect x="14" y="7.5" width="3.5" height="4.5" fill={color} stroke="none" />
          <path d="M4 13.2h10" stroke="#FAFAF2" strokeWidth="1.1" strokeDasharray="2 1.5" />
        </svg>
      );
    case 'battleship':
      return (
        <svg {...props}>
          <path d="M1.5 15.5l2.5 3.5h16l2.5-3.5H1.5z" fill={color} stroke="none" />
          <path d="M6 15.5V11h2.5V7h5V11H17v4.5" fill={color} stroke="none" />
          <path d="M5 12.5l-3.5-1.2M18 12.5l3.5-1.2M11 7V4.5" strokeWidth="1.8" />
        </svg>
      );
  }
};
