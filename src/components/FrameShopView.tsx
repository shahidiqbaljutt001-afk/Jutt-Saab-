import React, { useState } from 'react';
import { Sparkles, Crown, Coins, Check, ShoppingBag, ShieldCheck } from 'lucide-react';
import type { UserProfile } from '../shared/types';

interface FrameShopViewProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onNotify: (msg: string) => void;
}

const LUXURY_FRAMES = [
  { id: 'flame_gold_crown', name: 'Flame Gold Crown', price: 30_000_000, duration: '7 days', badge: 'HOT', color: 'from-amber-500 to-red-600' },
  { id: 'phoenix_wings', name: 'Phoenix Fire Wings', price: 30_000_000, duration: '7 days', badge: 'SVIP', color: 'from-orange-500 to-amber-400' },
  { id: 'ruby_diamond', name: 'Ruby Diamond Crown', price: 27_000_000, duration: '7 days', badge: 'VIP', color: 'from-rose-500 to-purple-600' },
  { id: 'ice_crystal_aura', name: 'Ice Crystal Aura', price: 24_000_000, duration: '7 days', badge: 'NEW', color: 'from-cyan-400 to-blue-600' },
  { id: 'mystic_purple', name: 'Mystic Purple Rose', price: 21_000_000, duration: '7 days', badge: 'RARITY', color: 'from-fuchsia-500 to-indigo-600' },
  { id: 'emerald_glow', name: 'Emerald Forest Glow', price: 15_000_000, duration: '7 days', badge: 'POPULAR', color: 'from-emerald-400 to-teal-600' },
  { id: 'golden_sunburst', name: 'Golden Sunburst', price: 12_000_000, duration: '7 days', badge: 'LIMITED', color: 'from-yellow-400 to-amber-600' },
  { id: 'sapphire_blue', name: 'Sapphire Blue Wave', price: 9_000_000, duration: '7 days', badge: 'CLASSIC', color: 'from-blue-400 to-indigo-700' },
  { id: 'royal_pink_heart', name: 'Royal Pink Blossom', price: 2_000_000, duration: '7 days', badge: 'SALE', color: 'from-pink-400 to-rose-500' },
];

export const FrameShopView: React.FC<FrameShopViewProps> = ({
  user,
  onUserUpdated,
  onNotify,
}) => {
  const [purchasingId, setPurchasingId] = useState<string | null>(null);

  const safeCoins = Number(user?.coins ?? 0) || 0;
  const activeFrame = user?.decorations?.frame || '';

  const handlePurchase = (frame: typeof LUXURY_FRAMES[0]) => {
    if (purchasingId) return;
    if (safeCoins < frame.price) {
      onNotify(`Insufficient My Own Coins! Need ${frame.price.toLocaleString()} Coins.`);
      return;
    }

    setPurchasingId(frame.id);
    setTimeout(() => {
      const newCoins = safeCoins - frame.price;
      const updatedUser: UserProfile = {
        ...user,
        coins: newCoins,
        decorations: {
          ...(user.decorations || {}),
          frame: frame.id,
        },
      };

      onUserUpdated(updatedUser);
      setPurchasingId(null);
      onNotify(`Successfully purchased and equipped "${frame.name}" for ${frame.duration}!`);
    }, 1000);
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-6 space-y-6 text-white">
      {/* Top Banner */}
      <div className="p-6 rounded-3xl bg-gradient-to-r from-[#23173A] via-[#150E26] to-[#0B0912] border border-[#D4AF37]/40 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#D4AF37]/20 border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
            <Crown className="w-7 h-7 text-[#F3CF65]" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#F3CF65]">Royal Frame Shop</h1>
            <p className="text-xs text-[#B6ACC8]">Equip legendary animated frames to shine in voice rooms &amp; chats.</p>
          </div>
        </div>

        <div className="px-4 py-3 rounded-2xl bg-[#09080D] border border-[#D4AF37]/30 flex items-center gap-3">
          <Coins className="w-5 h-5 text-[#F3CF65]" />
          <div>
            <div className="text-[10px] text-[#A89EC0]">My Balance</div>
            <div className="text-sm font-mono-num font-bold text-[#F3CF65]">{safeCoins.toLocaleString()} Coins</div>
          </div>
        </div>
      </div>

      {/* Frame Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {LUXURY_FRAMES.map((frame) => {
          const isEquipped = activeFrame === frame.id;
          const isAffordable = safeCoins >= frame.price;

          return (
            <div
              key={frame.id}
              className="relative p-5 rounded-3xl bg-gradient-to-br from-[#130F1F] via-[#0E0C18] to-[#08070F] border border-white/10 hover:border-[#D4AF37]/40 transition-all shadow-xl space-y-4"
            >
              {/* Badge */}
              <span className="absolute top-4 right-4 px-2.5 py-0.5 rounded-full bg-[#D4AF37] text-[#09080D] text-[10px] font-black uppercase tracking-wider">
                {frame.badge}
              </span>

              {/* Frame Preview Avatar Circle */}
              <div className="w-20 h-20 mx-auto relative rounded-full p-1 bg-gradient-to-tr from-[#D4AF37] to-[#F3CF65] shadow-lg flex items-center justify-center">
                <img
                  src={user.avatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150'}
                  alt="Avatar Preview"
                  className="w-full h-full rounded-full object-cover"
                />
              </div>

              {/* Title & Duration */}
              <div className="text-center space-y-1">
                <h3 className="font-display text-sm font-bold text-white">{frame.name}</h3>
                <div className="text-xs text-[#A89EC0] font-mono-num">{frame.duration} Rental</div>
              </div>

              {/* Price & Purchase Button */}
              <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
                <div className="font-mono-num font-bold text-[#F3CF65] text-sm sm:text-base">
                  {(frame.price / 1_000_000).toFixed(0)}M Coins
                </div>

                <button
                  type="button"
                  disabled={isEquipped || purchasingId === frame.id}
                  onClick={() => handlePurchase(frame)}
                  className={`min-h-[40px] px-5 rounded-xl text-xs font-extrabold shadow-lg inline-flex items-center gap-1.5 transition-all ${
                    isEquipped
                      ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 cursor-default'
                      : 'bg-gradient-to-r from-[#D4AF37] to-[#F3CF65] hover:brightness-105 text-[#09080D]'
                  }`}
                >
                  {isEquipped ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Equipped
                    </>
                  ) : purchasingId === frame.id ? (
                    'Purchasing...'
                  ) : (
                    'Purchase'
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
