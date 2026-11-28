import React from 'react';
import { DietaryType } from '../types/restaurant';

interface DietaryMarkProps {
  dietary: DietaryType;
  showLabel?: boolean;
}

/**
 * Standard Indian FSSAI vegetarian / non-vegetarian square emblem
 * paired with plain accessible text (never hue-only, never pill-boxed).
 */
export const DietaryMark: React.FC<DietaryMarkProps> = ({ dietary, showLabel = true }) => {
  const isVeg = dietary === 'veg';

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E]">
      <span
        aria-hidden="true"
        className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] ${
          isVeg ? 'border-[#15803D]' : 'border-[#B91C1C]'
        }`}
      >
        {isVeg ? (
          <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
        ) : (
          <span
            className="h-0 w-0 border-x-[3.5px] border-b-[6px] border-x-transparent border-b-[#B91C1C]"
          />
        )}
      </span>
      {showLabel && (
        <span className={isVeg ? 'text-[#166534]' : 'text-[#991B1B]'}>
          {isVeg ? 'Veg' : 'Non-Veg'}
        </span>
      )}
    </span>
  );
};
