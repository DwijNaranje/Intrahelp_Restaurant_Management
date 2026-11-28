import React, { useEffect, useState } from 'react';
import { FoodArtworkKey } from '../types/restaurant';

interface DishVisualProps {
  imageUrl?: string;
  artworkKey: FoodArtworkKey;
  alt: string;
  className?: string;
}

/**
 * Verified authentic food photographs bundled locally in /src/assets/images/.
 * Every Spice Garden dish has its own dedicated photograph matching the dish name.
 */
export const DEFAULT_DISH_PHOTOS: Partial<Record<FoodArtworkKey, string>> = {
  'paneer-tikka': '/src/assets/images/paneer_tikka_1795587526735.jpg',
  'veg-manchurian': '/src/assets/images/veg_manchurian_1795587431614.jpg',
  'veg-manchurian-gravy': '/src/assets/images/veg_manchurian_gravy_v2.jpg',
  'chicken-tikka': '/src/assets/images/chicken_tikka_1795587438979.jpg',
  'hara-bhara': '/src/assets/images/hara_bhara_kabab_1795587440188.jpg',
  'tandoori-prawns': '/src/assets/images/tandoori_prawns_1795587445895.jpg',
  'butter-chicken': '/src/assets/images/butter_chicken_1795587441691.jpg',
  'paneer-masala': '/src/assets/images/paneer_butter_masala_1795587533267.jpg',
  'kadhai-paneer': '/src/assets/images/kadhai_paneer.jpg',
  'dal-tadka': '/src/assets/images/dal_tadka_1795587443718.jpg',
  'palak-paneer': '/src/assets/images/lasooni_palak_paneer.jpg',
  'mutton-curry': '/src/assets/images/mutton_rogan_josh_v2.jpg',
  'masala-dosa': '/src/assets/images/masala_dosa.jpg',
  'veg-biryani': '/src/assets/images/veg_biryani_v2.jpg',
  'chicken-biryani': '/src/assets/images/chicken_dum_biryani.jpg',
  'mutton-biryani': '/src/assets/images/mutton_biryani.jpg',
  'butter-naan': '/src/assets/images/butter_naan.jpg',
  'garlic-naan': '/src/assets/images/garlic_naan_v2.jpg',
  'tandoori-roti': '/src/assets/images/tandoori_roti.jpg',
  'lachha-paratha': '/src/assets/images/lachha_paratha.jpg',
  'hakka-noodles': '/src/assets/images/hakka_noodles.jpg',
  'chilli-chicken': '/src/assets/images/chilli_chicken_dry.jpg',
  'cold-coffee': '/src/assets/images/cold_coffee.jpg',
  'lime-soda': '/src/assets/images/fresh_lime_soda.jpg',
  'mango-lassi': '/src/assets/images/alphonso_mango_lassi.jpg',
  'gulab-jamun': '/src/assets/images/gulab_jamun.jpg',
  'brownie-icecream': '/src/assets/images/brownie_ice_cream_v2.jpg',
};

/**
 * Curated, handcrafted editorial culinary illustrations rendered inline as crisp SVG.
 * Acts as both high-craft default artwork and resilient zero-broken-image fallback
 * whenever a restaurant owner has not uploaded a custom photograph.
 */
function CulinarySvg({ artworkKey }: { artworkKey: FoodArtworkKey }) {
  switch (artworkKey) {
    case 'hero-spice-garden':
      return (
        <svg viewBox="0 0 1200 675" className="h-full w-full object-cover" aria-hidden="true">
          <defs>
            <linearGradient id="sg-bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#2B1A12" />
              <stop offset="55%" stopColor="#452414" />
              <stop offset="100%" stopColor="#1C1410" />
            </linearGradient>
            <radialGradient id="sg-glow" cx="72%" cy="42%" r="55%">
              <stop offset="0%" stopColor="#EA580C" stopOpacity="0.34" />
              <stop offset="65%" stopColor="#B45309" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#1C1410" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="sg-copper" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#F59E0B" />
              <stop offset="50%" stopColor="#B45309" />
              <stop offset="100%" stopColor="#5C2D16" />
            </radialGradient>
            <radialGradient id="sg-curry" cx="42%" cy="38%" r="65%">
              <stop offset="0%" stopColor="#F97316" />
              <stop offset="60%" stopColor="#C2410C" />
              <stop offset="100%" stopColor="#7C2D12" />
            </radialGradient>
          </defs>
          <rect width="1200" height="675" fill="url(#sg-bg)" />
          <rect width="1200" height="675" fill="url(#sg-glow)" />

          {/* Subtle architectural brass arch backdrop */}
          <path
            d="M720 675 L720 260 Q940 80 1160 260 L1160 675 Z"
            fill="none"
            stroke="#D97706"
            strokeOpacity="0.16"
            strokeWidth="2"
          />
          <path
            d="M750 675 L750 280 Q940 125 1130 280 L1130 675 Z"
            fill="none"
            stroke="#F59E0B"
            strokeOpacity="0.10"
            strokeWidth="1.5"
          />

          {/* Main Copper Handi Platter (Right Focal Composition) */}
          <ellipse cx="910" cy="435" rx="225" ry="150" fill="#120B08" opacity="0.45" />
          <circle cx="900" cy="395" r="185" fill="url(#sg-copper)" />
          <circle cx="900" cy="395" r="165" fill="#291710" />
          <circle cx="900" cy="395" r="154" fill="url(#sg-curry)" />
          {/* Cream swirl */}
          <path
            d="M845 360 C890 325 960 345 952 400 C944 452 868 456 850 412 C838 382 878 364 904 385"
            fill="none"
            stroke="#FFF7ED"
            strokeWidth="9"
            strokeLinecap="round"
            opacity="0.88"
          />
          {/* Paneer/chicken chunks & coriander garnish */}
          <rect x="855" y="340" width="38" height="28" rx="9" fill="#FED7AA" transform="rotate(-14 855 340)" />
          <rect x="920" y="355" width="42" height="30" rx="10" fill="#FDBA74" transform="rotate(18 920 355)" />
          <rect x="880" y="420" width="40" height="26" rx="9" fill="#FED7AA" transform="rotate(-6 880 420)" />
          <circle cx="900" cy="392" r="9" fill="#15803D" />
          <circle cx="915" cy="384" r="6" fill="#22C55E" />
          <circle cx="888" cy="402" r="5" fill="#16A34A" />

          {/* Secondary Saffron Biryani Clay Bowl */}
          <circle cx="670" cy="515" r="110" fill="#3B2114" />
          <circle cx="670" cy="515" r="95" fill="#FEF3C7" />
          <circle cx="655" cy="495" r="40" fill="#F59E0B" opacity="0.5" />
          <circle cx="695" cy="530" r="35" fill="#EA580C" opacity="0.45" />
          <path d="M635 505 Q665 490 695 512" stroke="#78350F" strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M645 535 Q675 520 708 538" stroke="#92400E" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          <circle cx="672" cy="512" r="8" fill="#16A34A" />

          {/* Garlic Naan Stack (Top Right) */}
          <ellipse cx="1095" cy="215" rx="96" ry="62" fill="#FDE68A" transform="rotate(-24 1095 215)" />
          <ellipse cx="1085" cy="210" rx="84" ry="52" fill="#FCD34D" transform="rotate(-24 1085 210)" />
          <circle cx="1065" cy="196" r="10" fill="#92400E" opacity="0.5" />
          <circle cx="1110" cy="224" r="13" fill="#78350F" opacity="0.45" />
          <circle cx="1088" cy="205" r="5" fill="#15803D" />
          <circle cx="1104" cy="196" r="4" fill="#16A34A" />

          {/* Mint Chutney Small Brass Katori */}
          <circle cx="695" cy="285" r="56" fill="url(#sg-copper)" />
          <circle cx="695" cy="285" r="46" fill="#15803D" />
          <circle cx="688" cy="278" r="18" fill="#22C55E" opacity="0.45" />
        </svg>
      );

    case 'paneer-tikka':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F3ECE1" />
          <ellipse cx="205" cy="162" rx="150" ry="106" fill="#292524" />
          <ellipse cx="205" cy="158" rx="140" ry="96" fill="#373230" />
          {/* Skewers */}
          <line x1="78" y1="125" x2="330" y2="125" stroke="#A8A29E" strokeWidth="4" strokeLinecap="round" />
          <line x1="88" y1="186" x2="322" y2="186" stroke="#A8A29E" strokeWidth="4" strokeLinecap="round" />
          {/* Charred Paneer Tikka cubes & peppers */}
          {[122, 186, 250].map((x) => (
            <g key={x}>
              <rect x={x} y="102" width="42" height="42" rx="8" fill="#EA580C" />
              <rect x={x + 5} y="107" width="32" height="32" rx="6" fill="#FB923C" />
              <circle cx={x + 14} cy="116" r="4" fill="#7C2D12" opacity="0.65" />
              <circle cx={x + 28} cy="130" r="3.5" fill="#7C2D12" opacity="0.55" />
            </g>
          ))}
          <rect x="166" y="108" width="16" height="32" rx="5" fill="#16A34A" />
          <rect x="230" y="108" width="16" height="32" rx="5" fill="#DC2626" />
          {[136, 200, 262].map((x) => (
            <g key={x}>
              <rect x={x} y="164" width="42" height="42" rx="8" fill="#C2410C" />
              <rect x={x + 5} y="169" width="32" height="32" rx="6" fill="#F97316" />
              <circle cx={x + 24} cy="182" r="4" fill="#431407" opacity="0.6" />
            </g>
          ))}
          <rect x="180" y="170" width="16" height="30" rx="5" fill="#15803D" />
          {/* Mint chutney dip */}
          <circle cx="326" cy="224" r="34" fill="#E7E0D6" />
          <circle cx="326" cy="224" r="27" fill="#15803D" />
          <circle cx="320" cy="218" r="9" fill="#4ADE80" opacity="0.45" />
          {/* Lemon wedge */}
          <path d="M76 218 A28 28 0 0 1 124 238 Z" fill="#FACC15" />
        </svg>
      );

    case 'chicken-tikka':
    case 'tandoori-prawns':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#EFE7DC" />
          <ellipse cx="198" cy="156" rx="146" ry="102" fill="#1C1917" />
          <ellipse cx="198" cy="152" rx="135" ry="92" fill="#292524" />
          {/* Roasted Tandoori pieces */}
          <ellipse cx="145" cy="130" rx="38" ry="26" fill="#B91C1C" transform="rotate(-15 145 130)" />
          <ellipse cx="145" cy="128" rx="30" ry="18" fill="#EA580C" transform="rotate(-15 145 128)" />
          <ellipse cx="228" cy="124" rx="40" ry="28" fill="#991B1B" transform="rotate(10 228 124)" />
          <ellipse cx="228" cy="122" rx="31" ry="20" fill="#DC2626" transform="rotate(10 228 122)" />
          <ellipse cx="176" cy="186" rx="42" ry="26" fill="#B91C1C" transform="rotate(8 176 186)" />
          <ellipse cx="176" cy="184" rx="32" ry="18" fill="#F97316" transform="rotate(8 176 184)" />
          <ellipse cx="255" cy="178" rx="35" ry="24" fill="#991B1B" transform="rotate(-12 255 178)" />
          {/* Char marks & coriander */}
          <circle cx="152" cy="125" r="5" fill="#450A0A" opacity="0.65" />
          <circle cx="222" cy="120" r="6" fill="#450A0A" opacity="0.65" />
          <circle cx="195" cy="156" r="6" fill="#22C55E" />
          <circle cx="206" cy="162" r="4" fill="#16A34A" />
          {/* Pickled red onion rings */}
          <circle cx="112" cy="190" r="18" fill="none" stroke="#F43F5E" strokeWidth="4" />
          <circle cx="122" cy="198" r="12" fill="none" stroke="#FB7185" strokeWidth="3" />
          {/* Mint dip */}
          <circle cx="322" cy="222" r="32" fill="#D6CEC2" />
          <circle cx="322" cy="222" r="25" fill="#16A34A" />
        </svg>
      );

    case 'butter-chicken':
    case 'paneer-masala':
    case 'kadhai-paneer':
    case 'mutton-curry':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F4EDE3" />
          <circle cx="200" cy="154" r="118" fill="#78350F" opacity="0.16" />
          {/* Hammered copper handi */}
          <circle cx="200" cy="150" r="108" fill="#B45309" />
          <circle cx="200" cy="150" r="97" fill="#451A03" />
          <circle
            cx="200"
            cy="150"
            r="90"
            fill={
              artworkKey === 'mutton-curry'
                ? '#9A3412'
                : artworkKey === 'butter-chicken'
                  ? '#DC4B1A'
                  : '#EA580C'
            }
          />
          {/* Glossy cream spiral */}
          <path
            d="M162 128 C195 102 246 118 242 156 C238 192 178 196 164 166 C155 144 185 130 206 146"
            fill="none"
            stroke="#FFF7ED"
            strokeWidth="7"
            strokeLinecap="round"
            opacity="0.9"
          />
          {/* Rich chunks */}
          {artworkKey === 'paneer-masala' ? (
            <>
              <rect x="166" y="114" width="28" height="22" rx="5" fill="#FEF3C7" transform="rotate(-12 166 114)" />
              <rect x="212" y="128" width="28" height="22" rx="5" fill="#FDE68A" transform="rotate(15 212 128)" />
              <rect x="180" y="168" width="30" height="22" rx="5" fill="#FEF3C7" transform="rotate(-5 180 168)" />
            </>
          ) : (
            <>
              <ellipse cx="176" cy="128" rx="22" ry="15" fill="#9A3412" transform="rotate(-15 176 128)" />
              <ellipse cx="226" cy="144" rx="20" ry="14" fill="#7C2D12" transform="rotate(12 226 144)" />
              <ellipse cx="192" cy="176" rx="24" ry="15" fill="#9A3412" />
            </>
          )}
          {/* Coriander & butter pat */}
          <circle cx="200" cy="148" r="10" fill="#FDE047" opacity="0.85" />
          <circle cx="208" cy="144" r="6" fill="#15803D" />
          <circle cx="192" cy="155" r="5" fill="#22C55E" />
        </svg>
      );

    case 'dal-tadka':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F3ECE0" />
          <circle cx="200" cy="150" r="106" fill="#44403C" />
          <circle cx="200" cy="150" r="95" fill="#EAB308" />
          <circle cx="200" cy="150" r="85" fill="#FACC15" />
          {/* Red ghee tadka tempering */}
          <path
            d="M150 142 Q190 112 235 135 Q256 165 205 182 Q162 180 150 142 Z"
            fill="#DC2626"
            opacity="0.72"
          />
          {/* Dried red chillies & cumin seeds */}
          <path d="M174 136 Q204 126 226 144" stroke="#7F1D1D" strokeWidth="7" strokeLinecap="round" fill="none" />
          <circle cx="186" cy="158" r="3" fill="#451A03" />
          <circle cx="212" cy="162" r="3" fill="#451A03" />
          <circle cx="202" cy="146" r="7" fill="#15803D" />
          <circle cx="190" cy="142" r="5" fill="#22C55E" />
        </svg>
      );

    case 'palak-paneer':
    case 'hara-bhara':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F2ECE2" />
          <circle cx="200" cy="150" r="106" fill="#292524" />
          <circle cx="200" cy="150" r="94" fill="#166534" />
          <circle cx="200" cy="150" r="84" fill="#15803D" />
          {artworkKey === 'palak-paneer' ? (
            <>
              <rect x="160" y="114" width="30" height="24" rx="6" fill="#FEF9C3" transform="rotate(-10 160 114)" />
              <rect x="210" y="122" width="30" height="24" rx="6" fill="#FEF3C7" transform="rotate(14 210 122)" />
              <rect x="176" y="164" width="32" height="24" rx="6" fill="#FEF9C3" transform="rotate(-6 176 164)" />
              <path d="M168 152 Q200 135 234 156" stroke="#FFFBEB" strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.85" />
            </>
          ) : (
            <>
              {[
                [160, 126],
                [232, 126],
                [162, 180],
                [234, 180],
              ].map(([cx, cy], i) => (
                <g key={i}>
                  <circle cx={cx} cy={cy} r="28" fill="#14532D" />
                  <circle cx={cx} cy={cy} r="23" fill="#22C55E" opacity="0.7" />
                  <ellipse cx={cx} cy={cy} rx="9" ry="5" fill="#FEF3C7" transform={`rotate(25 ${cx} ${cy})`} />
                </g>
              ))}
            </>
          )}
        </svg>
      );

    case 'veg-biryani':
    case 'chicken-biryani':
    case 'mutton-biryani':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F3ECE2" />
          {/* Clay Handi */}
          <circle cx="192" cy="152" r="108" fill="#7C2D12" />
          <circle cx="192" cy="152" r="96" fill="#9A3412" />
          <circle cx="192" cy="152" r="88" fill="#FFFBEB" />
          {/* Saffron layered basmati zones */}
          <circle cx="168" cy="134" r="42" fill="#F59E0B" opacity="0.58" />
          <circle cx="222" cy="166" r="38" fill="#EA580C" opacity="0.45" />
          <circle cx="185" cy="176" r="34" fill="#FDE047" opacity="0.55" />
          {/* Basmati grains & caramelized onions */}
          <path d="M144 148 Q174 134 202 152" stroke="#78350F" strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M172 178 Q208 164 236 180" stroke="#92400E" strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M158 122 Q190 112 224 128" stroke="#B45309" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          {artworkKey !== 'veg-biryani' && (
            <>
              <ellipse cx="194" cy="144" rx="22" ry="14" fill="#9A3412" transform="rotate(-14 194 144)" />
              <ellipse cx="226" cy="160" rx="18" ry="12" fill="#7C2D12" transform="rotate(18 226 160)" />
            </>
          )}
          {/* Mint sprigs */}
          <circle cx="192" cy="152" r="8" fill="#15803D" />
          <circle cx="204" cy="146" r="6" fill="#22C55E" />
          {/* Side Cucumber Raita bowl */}
          <circle cx="328" cy="216" r="38" fill="#E7E0D6" />
          <circle cx="328" cy="216" r="31" fill="#FFFFFF" />
          <circle cx="322" cy="212" r="4" fill="#16A34A" />
          <circle cx="336" cy="222" r="3" fill="#EA580C" />
        </svg>
      );

    case 'butter-naan':
    case 'garlic-naan':
    case 'tandoori-roti':
    case 'lachha-paratha':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F4EDE2" />
          {/* Wooden serving board */}
          <rect x="64" y="64" width="272" height="172" rx="22" fill="#78350F" opacity="0.88" />
          <rect x="74" y="74" width="252" height="152" rx="16" fill="#92400E" opacity="0.6" />
          {/* Stacked Naans */}
          <ellipse cx="182" cy="154" rx="92" ry="56" fill="#FDE68A" transform="rotate(-14 182 154)" />
          <ellipse cx="224" cy="146" rx="88" ry="54" fill="#FEF3C7" transform="rotate(10 224 146)" />
          {/* Blisters */}
          <ellipse cx="196" cy="134" rx="16" ry="10" fill="#B45309" opacity="0.52" />
          <ellipse cx="248" cy="158" rx="14" ry="9" fill="#92400E" opacity="0.48" />
          <ellipse cx="152" cy="166" rx="12" ry="8" fill="#92400E" opacity="0.44" />
          {/* Garlic & Coriander bits */}
          {artworkKey === 'garlic-naan' && (
            <>
              <circle cx="212" cy="146" r="5" fill="#15803D" />
              <circle cx="232" cy="136" r="4" fill="#16A34A" />
              <circle cx="186" cy="158" r="4.5" fill="#15803D" />
              <circle cx="226" cy="162" r="3.5" fill="#F59E0B" />
              <circle cx="204" cy="132" r="3.5" fill="#FEF08A" />
            </>
          )}
        </svg>
      );

    case 'hakka-noodles':
    case 'veg-manchurian':
    case 'veg-manchurian-gravy':
    case 'chilli-chicken':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F2ECE3" />
          <circle cx="200" cy="152" r="106" fill="#1C1917" />
          <circle cx="200" cy="152" r="94" fill="#292524" />
          {artworkKey === 'hakka-noodles' ? (
            <>
              <circle cx="200" cy="152" r="82" fill="#FDE68A" />
              <path d="M135 135 Q195 100 262 142" stroke="#D97706" strokeWidth="7" fill="none" strokeLinecap="round" />
              <path d="M132 162 Q200 128 265 168" stroke="#B45309" strokeWidth="6" fill="none" strokeLinecap="round" />
              <path d="M145 186 Q205 156 254 190" stroke="#D97706" strokeWidth="7" fill="none" strokeLinecap="round" />
              <line x1="158" y1="126" x2="188" y2="144" stroke="#DC2626" strokeWidth="5" strokeLinecap="round" />
              <line x1="215" y1="142" x2="242" y2="128" stroke="#16A34A" strokeWidth="5" strokeLinecap="round" />
              <line x1="184" y1="176" x2="218" y2="168" stroke="#16A34A" strokeWidth="5" strokeLinecap="round" />
            </>
          ) : (
            <>
              <circle cx="200" cy="152" r="84" fill="#7C2D12" />
              {[
                [162, 128],
                [218, 122],
                [242, 166],
                [188, 178],
                [148, 170],
              ].map(([cx, cy], idx) => (
                <g key={idx}>
                  <circle cx={cx} cy={cy} r="24" fill="#9A3412" />
                  <circle cx={cx - 4} cy={cy - 4} r="17" fill="#C2410C" />
                  <circle cx={cx - 8} cy={cy - 8} r="5" fill="#FED7AA" opacity="0.45" />
                </g>
              ))}
              {/* Spring onion rings */}
              <circle cx="195" cy="148" r="5" fill="#22C55E" />
              <circle cx="212" cy="158" r="4" fill="#4ADE80" />
              <circle cx="176" cy="156" r="4.5" fill="#22C55E" />
            </>
          )}
          {/* Chopsticks */}
          <line x1="265" y1="68" x2="365" y2="124" stroke="#78350F" strokeWidth="6" strokeLinecap="round" />
          <line x1="256" y1="86" x2="360" y2="136" stroke="#92400E" strokeWidth="6" strokeLinecap="round" />
        </svg>
      );

    case 'masala-dosa':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F4EDE2" />
          {/* Brass Thali */}
          <ellipse cx="200" cy="154" rx="158" ry="104" fill="#D97706" opacity="0.3" />
          <ellipse cx="200" cy="150" rx="150" ry="96" fill="#E7E0D6" />
          {/* Banana leaf accent */}
          <ellipse cx="200" cy="150" rx="138" ry="84" fill="#15803D" opacity="0.88" />
          {/* Crispy Golden Rolled Dosa */}
          <path
            d="M72 178 L314 114 C332 110 342 132 326 144 L98 206 C76 212 58 186 72 178 Z"
            fill="#D97706"
          />
          <path
            d="M84 182 L310 122 C320 120 324 130 316 135 L98 194 Z"
            fill="#F59E0B"
          />
          {/* Sambar & Coconut Chutney katoris */}
          <circle cx="132" cy="108" r="28" fill="#D6D3D1" />
          <circle cx="132" cy="108" r="22" fill="#EA580C" />
          <circle cx="206" cy="96" r="26" fill="#D6D3D1" />
          <circle cx="206" cy="96" r="20" fill="#FAF8F5" />
          <circle cx="206" cy="96" r="4" fill="#15803D" />
          <circle cx="274" cy="196" r="25" fill="#D6D3D1" />
          <circle cx="274" cy="196" r="19" fill="#DC2626" />
        </svg>
      );

    case 'cold-coffee':
    case 'lime-soda':
    case 'mango-lassi':
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F4EFE7" />
          <ellipse cx="200" cy="248" rx="68" ry="14" fill="#1C1917" opacity="0.12" />
          {/* Tall Glass */}
          <path d="M148 70 L252 70 L236 242 L164 242 Z" fill="#FFFFFF" stroke="#D6CEC2" strokeWidth="4" />
          <path
            d="M155 104 L245 104 L232 234 L168 234 Z"
            fill={
              artworkKey === 'cold-coffee'
                ? '#92400E'
                : artworkKey === 'mango-lassi'
                  ? '#F59E0B'
                  : '#DCFCE7'
            }
          />
          {/* Froth / Ice Cubes / Lime */}
          {artworkKey === 'cold-coffee' && (
            <>
              <ellipse cx="200" cy="104" rx="44" ry="14" fill="#FEF3C7" />
              <path d="M172 102 Q200 116 228 100" stroke="#451A03" strokeWidth="4" fill="none" />
            </>
          )}
          {artworkKey === 'lime-soda' && (
            <>
              <circle cx="198" cy="166" r="24" fill="#84CC16" opacity="0.7" />
              <circle cx="198" cy="166" r="18" fill="#ECFCCB" />
              <circle cx="182" cy="132" r="5" fill="#FFFFFF" />
              <circle cx="216" cy="196" r="4" fill="#FFFFFF" />
              <circle cx="212" cy="118" r="10" fill="#15803D" />
            </>
          )}
          {artworkKey === 'mango-lassi' && (
            <>
              <ellipse cx="200" cy="104" rx="44" ry="12" fill="#FDE68A" />
              <circle cx="194" cy="102" r="4" fill="#15803D" />
              <circle cx="208" cy="104" r="3" fill="#B45309" />
            </>
          )}
          {/* Straw */}
          <line x1="216" y1="36" x2="196" y2="178" stroke="#EA580C" strokeWidth="7" strokeLinecap="round" />
        </svg>
      );

    case 'gulab-jamun':
    case 'brownie-icecream':
    default:
      return (
        <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
          <rect width="400" height="300" fill="#F3ECE2" />
          <circle cx="200" cy="154" r="104" fill="#B45309" opacity="0.18" />
          {artworkKey === 'brownie-icecream' ? (
            <>
              <ellipse cx="200" cy="162" rx="124" ry="82" fill="#1C1917" />
              {/* Warm chocolate brownie square */}
              <rect x="136" y="122" width="128" height="80" rx="12" fill="#451A03" />
              <rect x="142" y="128" width="116" height="68" rx="8" fill="#5C260B" />
              {/* Vanilla ice cream scoop */}
              <circle cx="200" cy="134" r="36" fill="#FFFBEB" />
              {/* Hot chocolate fudge drizzle */}
              <path
                d="M174 126 Q190 150 202 124 Q216 154 228 130"
                stroke="#3B1605"
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
              />
            </>
          ) : (
            <>
              <circle cx="200" cy="150" r="96" fill="#B45309" />
              <circle cx="200" cy="150" r="85" fill="#FEF3C7" />
              {[
                [172, 134],
                [226, 136],
                [198, 178],
              ].map(([cx, cy], idx) => (
                <g key={idx}>
                  <circle cx={cx} cy={cy} r="28" fill="#7C2D12" />
                  <circle cx={cx - 4} cy={cy - 4} r="22" fill="#9A3412" />
                  <circle cx={cx - 10} cy={cy - 10} r="6" fill="#FDBA74" opacity="0.45" />
                  <circle cx={cx + 2} cy={cy - 4} r="3" fill="#22C55E" />
                </g>
              ))}
            </>
          )}
        </svg>
      );
  }
}

export const DishVisual: React.FC<DishVisualProps> = ({
  imageUrl,
  artworkKey,
  alt,
  className = 'h-full w-full',
}) => {
  const defaultPhoto = DEFAULT_DISH_PHOTOS[artworkKey];
  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [fallbackPhotoFailed, setFallbackPhotoFailed] = useState(false);

  useEffect(() => {
    setPrimaryFailed(false);
    setFallbackPhotoFailed(false);
  }, [imageUrl, artworkKey]);

  const resolvedSrc =
    imageUrl && !primaryFailed
      ? imageUrl
      : defaultPhoto && !fallbackPhotoFailed
        ? defaultPhoto
        : undefined;

  if (resolvedSrc) {
    return (
      <img
        src={resolvedSrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          if (imageUrl && resolvedSrc === imageUrl) {
            setPrimaryFailed(true);
          } else {
            setFallbackPhotoFailed(true);
          }
        }}
        className={`${className} object-cover object-center`}
      />
    );
  }

  return (
    <div className={`${className} overflow-hidden bg-[#F3ECE2]`} role="img" aria-label={alt}>
      <CulinarySvg artworkKey={artworkKey} />
    </div>
  );
};

export const ARTWORK_PRESET_OPTIONS: { key: FoodArtworkKey; label: string }[] = [
  { key: 'paneer-tikka', label: 'Paneer Tikka' },
  { key: 'veg-manchurian', label: 'Veg Manchurian (Dry)' },
  { key: 'chicken-tikka', label: 'Chicken Tikka' },
  { key: 'hara-bhara', label: 'Hara Bhara Kabab' },
  { key: 'tandoori-prawns', label: 'Tandoori Ajwaini Prawns' },
  { key: 'butter-chicken', label: 'Butter Chicken' },
  { key: 'paneer-masala', label: 'Paneer Butter Masala' },
  { key: 'dal-tadka', label: 'Dal Tadka' },
  { key: 'kadhai-paneer', label: 'Kadhai Paneer' },
  { key: 'palak-paneer', label: 'Lasooni Palak Paneer' },
  { key: 'mutton-curry', label: 'Mutton Rogan Josh' },
  { key: 'masala-dosa', label: 'Masala Dosa' },
  { key: 'veg-biryani', label: 'Veg Biryani' },
  { key: 'chicken-biryani', label: 'Chicken Dum Biryani' },
  { key: 'mutton-biryani', label: 'Mutton Biryani' },
  { key: 'butter-naan', label: 'Butter Naan' },
  { key: 'garlic-naan', label: 'Garlic Naan' },
  { key: 'tandoori-roti', label: 'Tandoori Roti' },
  { key: 'lachha-paratha', label: 'Lachha Paratha' },
  { key: 'hakka-noodles', label: 'Hakka Noodles' },
  { key: 'veg-manchurian-gravy', label: 'Veg Manchurian Gravy' },
  { key: 'chilli-chicken', label: 'Chilli Chicken Dry' },
  { key: 'cold-coffee', label: 'Cold Coffee' },
  { key: 'lime-soda', label: 'Fresh Lime Soda' },
  { key: 'mango-lassi', label: 'Alphonso Mango Lassi' },
  { key: 'gulab-jamun', label: 'Gulab Jamun' },
  { key: 'brownie-icecream', label: 'Brownie with Ice Cream' },
];
