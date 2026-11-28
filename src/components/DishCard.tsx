import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { MenuItem } from '../types/restaurant';
import { formatINR } from '../utils/formatters';
import { DietaryMark } from './DietaryMark';
import { DishVisual } from './FoodArtwork';

interface DishCardProps {
  dish: MenuItem;
  categoryName?: string;
  quantityInCart: number;
  onAdd: () => void;
  onUpdateQuantity: (nextQty: number) => void;
}

export const DishCard: React.FC<DishCardProps> = ({
  dish,
  categoryName,
  quantityInCart,
  onAdd,
  onUpdateQuantity,
}) => {
  return (
    <article
      className={`group flex flex-col overflow-hidden rounded-xl border border-[#E7E0D6] bg-white transition-all duration-200 ${
        dish.available
          ? 'hover:-translate-y-0.5 hover:border-[#D6CBC0] hover:shadow-md'
          : 'opacity-75'
      }`}
    >
      {/* 4:3 Dish Photography / Handcrafted Artwork */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F3ECE2]">
        <DishVisual
          imageUrl={dish.imageUrl}
          artworkKey={dish.artworkKey}
          alt={dish.name}
          className={`h-full w-full transition-transform duration-300 ${
            dish.available ? 'group-hover:scale-[1.03]' : 'grayscale-[45%]'
          }`}
        />
        {!dish.available && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#1C1917]/55 px-4">
            <span className="rounded-md bg-white/95 px-3 py-1.5 text-xs font-semibold tracking-wide text-[#1C1917]">
              Currently Unavailable
            </span>
          </div>
        )}
      </div>

      {/* Content Zone */}
      <div className="flex flex-1 flex-col p-4">
        {/* Clean unboxed metadata row */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#78716C]">
          <DietaryMark dietary={dish.dietary} />
          {categoryName && (
            <>
              <span aria-hidden="true">·</span>
              <span>{categoryName}</span>
            </>
          )}
          {dish.popular && dish.available && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#C2410C]">House Favourite</span>
            </>
          )}
        </div>

        <h3 className="mt-2 text-base font-semibold leading-snug text-[#1C1917]">{dish.name}</h3>

        <p className="mt-1.5 line-clamp-2 flex-1 text-sm leading-relaxed text-[#57534E]">
          {dish.description}
        </p>

        {dish.servingNote && (
          <p className="mt-2 text-xs text-[#78716C]">{dish.servingNote}</p>
        )}

        {/* Footer price + cart stepper baseline */}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#F3EFE9] pt-3.5">
          <div className="font-mono text-base font-semibold text-[#1C1917] tabular-nums">
            {formatINR(dish.price)}
          </div>

          {!dish.available ? (
            <span className="text-xs font-medium text-[#78716C]">Unavailable</span>
          ) : quantityInCart > 0 ? (
            <div
              className="inline-flex items-center rounded-lg border border-[#EA580C] bg-[#FFF7ED]"
              aria-label={`Quantity controls for ${dish.name}`}
            >
              <button
                type="button"
                onClick={() => onUpdateQuantity(quantityInCart - 1)}
                aria-label={`Decrease quantity of ${dish.name}`}
                className="flex h-9 w-9 items-center justify-center text-[#C2410C] transition-colors hover:bg-[#EA580C]/10"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[1.75rem] text-center font-mono text-sm font-semibold text-[#9A3412] tabular-nums">
                {quantityInCart}
              </span>
              <button
                type="button"
                onClick={() => onUpdateQuantity(quantityInCart + 1)}
                aria-label={`Increase quantity of ${dish.name}`}
                className="flex h-9 w-9 items-center justify-center text-[#C2410C] transition-colors hover:bg-[#EA580C]/10"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onAdd}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#EA580C] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
