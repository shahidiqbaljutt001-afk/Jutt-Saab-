import React, { useState } from 'react';
import { Sparkles, Gift, Coins, Send, X, Users } from 'lucide-react';
import type { UserProfile } from '../shared/types';

interface CreateGiftModalProps {
  user: UserProfile;
  recipientName?: string;
  onClose: () => void;
  onSendGift: (gift: { id: string; name: string; price: number; emoji: string }, isAll?: boolean) => void;
  onNotify: (msg: string) => void;
}

const ROOM_GIFTS = [
  { id: 'rose', name: 'Rose', price: 100, emoji: '🌹' },
  { id: 'bouquet', name: 'Love Bouquet', price: 1000, emoji: '💐' },
  { id: 'ring', name: 'Diamond Ring', price: 5000, emoji: '💍' },
  { id: 'sports_car', name: 'Royal Sports Car', price: 20000, emoji: '🏎️' },
  { id: 'castle', name: 'Golden Castle', price: 100000, emoji: '🏰' },
  { id: 'yacht', name: 'Royal Superyacht', price: 500000, emoji: '🛥️' },
  { id: 'galaxy', name: 'Galaxy Crown', price: 1000000, emoji: '🌌' },
];

export const CreateGiftModal: React.FC<CreateGiftModalProps> = ({
  user,
  recipientName = 'Room Host',
  onClose,
  onSendGift,
  onNotify,
}) => {
  const [selectedGift, setSelectedGift] = useState(ROOM_GIFTS[0]);
  const [quantity, setQuantity] = useState<number>(1);
  const [sendToAll, setSendToAll] = useState<boolean>(false);

  const safeCoins = Number(user?.coins ?? 0) || 0;
  const multiplier = sendToAll ? 8 * quantity : quantity;
  const totalPrice = selectedGift.price * multiplier;

  const handleSend = () => {
    if (safeCoins < totalPrice) {
      onNotify('Insufficient My Own Coins to send this gift.');
      return;
    }

    if (sendToAll) {
      onSendGift({ ...selectedGift, name: `${selectedGift.name} (To Everyone)` }, true);
      onNotify(`Sent ${selectedGift.name} to EVERYONE in the room!`);
    } else {
      for (let i = 0; i < quantity; i++) {
        onSendGift(selectedGift, false);
      }
      onNotify(`Sent ${quantity}x ${selectedGift.name} to ${recipientName}!`);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-3xl bg-gradient-to-br from-[#1B122C] via-[#120D1F] to-[#0A0712] border border-[#D4AF37]/40 shadow-2xl p-5 space-y-5 text-white">
        
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-2xl bg-[#D4AF37]/20 border border-[#D4AF37]/50 flex items-center justify-center">
              <Gift className="w-5 h-5 text-[#F3CF65]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#F3CF65]">Royal Gift Shop</h2>
              <p className="text-xs text-[#A89EC0]">
                {sendToAll ? 'Sending to All Room Members' : `Sending to ${recipientName}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div className="p-3.5 rounded-2xl bg-[#0B0912] border border-white/10 flex items-center justify-between">
            <div className="text-xs text-[#A89EC0]">My Balance</div>
            <div className="text-sm font-mono-num font-bold text-[#F3CF65] flex items-center gap-1.5">
              <Coins className="w-4 h-4" /> {safeCoins.toLocaleString()} Coins
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSendToAll(!sendToAll)}
            className={`w-full py-3 px-4 rounded-2xl border text-xs font-bold flex items-center justify-between transition-all ${
              sendToAll
                ? 'bg-gradient-to-r from-[#D4AF37] to-[#F3CF65] border-[#F3CF65] text-[#09080D] shadow-lg'
                : 'bg-[#0B0912] border-white/15 text-[#C4B5FD] hover:border-white/30'
            }`}
          >
            <span className="flex items-center gap-2">
              <Users className="w-4 h-4" /> Send Gift to ALL Users in Room (All Seats)
            </span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${sendToAll ? 'bg-[#09080D] text-[#F3CF65]' : 'bg-white/10 text-white'}`}>
              {sendToAll ? 'ACTIVE (ALL)' : 'SINGLE'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5 max-h-52 overflow-y-auto pr-1">
          {ROOM_GIFTS.map((gift) => {
            const isSelected = selectedGift.id === gift.id;
            return (
              <button
                key={gift.id}
                type="button"
                onClick={() => setSelectedGift(gift)}
                className={`p-3 rounded-2xl border text-center space-y-1.5 transition-all ${
                  isSelected
                    ? 'bg-gradient-to-b from-[#3B2265] to-[#1A102F] border-[#D4AF37] shadow-lg scale-105'
                    : 'bg-[#0B0912] border-white/10 hover:border-white/30'
                }`}
              >
                <div className="text-3xl">{gift.emoji}</div>
                <div className="text-xs font-bold text-white truncate">{gift.name}</div>
                <div className="text-[11px] font-mono-num text-[#F3CF65]">{gift.price.toLocaleString()}</div>
              </button>
            );
          })}
        </div>

        {!sendToAll && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#D6CEE8]">Select Quantity:</div>
            <div className="grid grid-cols-4 gap-2">
              {[1, 10, 66, 520].map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setQuantity(qty)}
                  className={`py-2.5 rounded-xl border text-xs font-bold ${
                    quantity === qty
                      ? 'bg-[#7C3AED] border-white text-white'
                      : 'bg-[#0B0912] border-white/10 text-[#C4B5FD]'
                  }`}
                >
                  x{qty}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-white/10">
          <div>
            <div className="text-[10px] text-[#A89EC0]">Total Cost</div>
            <div className="text-lg font-mono-num font-bold text-[#F3CF65]">{totalPrice.toLocaleString()} Coins</div>
          </div>
          <button
            type="button"
            onClick={handleSend}
            className="min-h-[46px] px-6 rounded-2xl bg-gradient-to-r from-[#D4AF37] to-[#F3CF65] text-[#09080D] font-extrabold text-sm shadow-xl hover:brightness-105 inline-flex items-center gap-2"
          >
            <Send className="w-4 h-4" /> {sendToAll ? 'Send to Everyone' : 'Send Gift'}
          </button>
        </div>

      </div>
    </div>
  );
};
