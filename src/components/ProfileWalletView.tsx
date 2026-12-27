import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Coins,
  Crown,
  Eye,
  Gift,
  ImagePlus,
  Lock,
  LogOut,
  MessageSquare,
  Palette,
  Save,
  Sparkles,
  Trash2,
  Trophy,
  Waves,
} from 'lucide-react';
import {
  claimDailyBonus,
  deleteMyAccountApi,
  fetchWallet,
  logoutUser,
  updateProfile,
  uploadProfileAvatar,
} from '../services/api';
import {
  DECORATION_CATALOG,
  DEFAULT_USER_DECORATIONS,
  getChatBubbleClass,
  getEntryEffectConfig,
  getMicWaveRingClass,
  getPersonalBgClass,
  isDecorationUnlockedForUser,
  type DecorationCategory,
  type DecorationItem,
} from '../shared/decorations';
import {
  AVATAR_OPTIONS,
  DEFAULT_COIN_EXCHANGE_SETTINGS,
  ROLE_LABELS,
  type CoinExchangeRecord,
  type CoinExchangeSettings,
  type CoinTransactionRecord,
  type CustomFrameDefinition,
  type FrameOwnershipInfo,
  type UserProfile,
} from '../shared/types';
import { AvatarWithFrame } from './AvatarWithFrame';
import { DualCoinWalletSection } from './DualCoinWalletSection';
import { FrameShopView } from './FrameShopView';
import { PersonalPageModal } from './PersonalPageModal';
import { RoomThemeBackdrop } from './RoomThemeBackdrop';
import { PayPalCoinStore } from './PayPalCoinStore';

interface ProfileWalletViewProps {
  user: UserProfile;
  mode?: 'profile' | 'wallet';
  initialTab?: DecorationCategory;
  onUserUpdated: (user: UserProfile) => void;
  onLoggedOut: () => void;
  onNotify: (msg: string) => void;
}

export const ProfileWalletView: React.FC<ProfileWalletViewProps> = ({
  user,
  mode = 'profile',
  onUserUpdated,
  onLoggedOut,
  onNotify,
}) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [saving, setSaving] = useState(false);

  const [canClaimDaily, setCanClaimDaily] = useState(false);
  const [dailyRewardAmount, setDailyRewardAmount] = useState(1000000);
  const [dailyRewardEnabled, setDailyRewardEnabled] = useState(true);
  const [history, setHistory] = useState<CoinTransactionRecord[]>([]);
  const [exchangeSettings, setExchangeSettings] = useState<CoinExchangeSettings>({
    ...DEFAULT_COIN_EXCHANGE_SETTINGS,
  });
  const [exchangeHistory, setExchangeHistory] = useState<CoinExchangeRecord[]>([]);
  const [claiming, setClaiming] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [showPersonalPage, setShowPersonalPage] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarFileRef = useRef<HTMLInputElement | null>(null);

  const dec = { ...DEFAULT_USER_DECORATIONS, ...(user.decorations || {}) };
  const safeOwnCoins = Number(user?.coins ?? 0) || 0;
  const safeExchangeCoins = Number(user?.exchangeCoins ?? 0) || 0;
  const safeGiftsReceived = Number(user?.giftsReceivedValue ?? 0) || 0;
  const safeDailyReward = Number(dailyRewardAmount ?? 0) || 0;
  const safeAvatarUrl = avatarUrl || '';

  const loadWallet = async () => {
    try {
      const data = await fetchWallet();
      const raw = data as unknown as Record<string, unknown>;
      setCanClaimDaily(Boolean(data?.canClaimDaily));
      setDailyRewardAmount(
        typeof data?.dailyRewardAmount === 'number' && Number.isFinite(data.dailyRewardAmount)
          ? data.dailyRewardAmount
          : 1000000
      );
      setDailyRewardEnabled(
        typeof data?.dailyRewardEnabled === 'boolean' ? data.dailyRewardEnabled : true
      );
      setHistory(Array.isArray(data?.history) ? data.history : []);
      if (data?.exchangeSettings && typeof data.exchangeSettings === 'object') {
        const es = data.exchangeSettings;
        setExchangeSettings({
          ...DEFAULT_COIN_EXCHANGE_SETTINGS,
          ...es,
          enabled:
            typeof es.enabled === 'boolean'
              ? es.enabled
              : DEFAULT_COIN_EXCHANGE_SETTINGS.enabled,
          rateFromCoins:
            typeof es.rateFromCoins === 'number' && Number.isFinite(es.rateFromCoins)
              ? es.rateFromCoins
              : DEFAULT_COIN_EXCHANGE_SETTINGS.rateFromCoins,
          rateToExchangeCoins:
            typeof es.rateToExchangeCoins === 'number' && Number.isFinite(es.rateToExchangeCoins)
              ? es.rateToExchangeCoins
              : DEFAULT_COIN_EXCHANGE_SETTINGS.rateToExchangeCoins,
          minExchangeAmount:
            typeof es.minExchangeAmount === 'number' && Number.isFinite(es.minExchangeAmount)
              ? es.minExchangeAmount
              : DEFAULT_COIN_EXCHANGE_SETTINGS.minExchangeAmount,
        });
      }
      if (Array.isArray(data?.exchangeHistory)) {
        setExchangeHistory(data.exchangeHistory);
      }
      const nextOwnCoins =
        typeof data?.ownCoins === 'number' && Number.isFinite(data.ownCoins)
          ? data.ownCoins
          : typeof raw?.coins === 'number' && Number.isFinite(raw.coins)
            ? raw.coins
            : safeOwnCoins;
      const nextExchangeCoins =
        typeof data?.exchangeCoins === 'number' && Number.isFinite(data.exchangeCoins)
          ? data.exchangeCoins
          : safeExchangeCoins;
      if (nextOwnCoins !== safeOwnCoins || nextExchangeCoins !== safeExchangeCoins) {
        onUserUpdated({ ...user, coins: nextOwnCoins, exchangeCoins: nextExchangeCoins });
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load your wallet.');
    }
  };

  useEffect(() => {
    if (mode !== 'wallet') return;
    void loadWallet();
  }, [mode, user.coins, user.exchangeCoins]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateProfile({ displayName, bio, avatarUrl });
      onUserUpdated(res.user);
      onNotify('Profile updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    onLoggedOut();
  };

  return (
    <div className="w-full min-w-0 max-w-5xl mx-auto px-4 sm:px-6 pb-24 md:pb-12 space-y-6 overflow-x-clip">
      {/* Top Personal Banner Summary */}
      <div
        className={`p-5 sm:p-6 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl ${getPersonalBgClass(
          dec.personalBg
        )}`}
      >
        <div className="flex min-w-0 items-center gap-4">
          <AvatarWithFrame
            avatarUrl={user.avatarUrl}
            displayName={user.displayName}
            frameId={dec.frame}
            frameMeta={user.activeFrameMeta}
            micWaveId={dec.micWave}
            size="lg"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="max-w-full break-words font-display text-xl sm:text-2xl font-bold text-[#F3CF65]">{user.displayName}</h1>
              {user.vipTier !== 'none' && (
                <span className="px-2 py-0.5 rounded bg-[#D4AF37] text-[#09080D] text-[10px] font-bold uppercase inline-flex items-center gap-1">
                  <Crown className="w-3 h-3" />
                  {user.vipTier.toUpperCase()}
                </span>
              )}
            </div>
            <div className="text-xs text-[#D6CEE8] break-all">
              @{user.username} · {user.email}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPersonalPage(true)}
            className="min-h-[44px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#F3CF65] text-[#09080D] text-xs font-bold inline-flex items-center justify-center gap-1.5"
          >
            <Eye className="w-4 h-4" />
            Personal Page
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[44px] px-4 rounded-xl bg-black/40 hover:bg-rose-950/70 border border-white/15 hover:border-rose-500/40 text-xs font-semibold text-[#E6DFF5] inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>

      {mode === 'wallet' && (
        <>
          <PayPalCoinStore user={user} onUserUpdated={onUserUpdated} onNotify={onNotify} />
          <DualCoinWalletSection
            user={user}
            exchangeSettings={exchangeSettings}
            exchangeHistory={exchangeHistory}
            onExchangeCompleted={(payload) => {
              if (payload?.user) onUserUpdated(payload.user);
              if (payload?.exchangeSettings) {
                setExchangeSettings({ ...DEFAULT_COIN_EXCHANGE_SETTINGS, ...payload.exchangeSettings });
              }
              if (Array.isArray(payload?.exchangeHistory)) {
                setExchangeHistory(payload.exchangeHistory);
              }
              void loadWallet();
            }}
            onNotify={onNotify}
          />
        </>
      )}

      {mode === 'profile' && (
        <div className="space-y-4 max-w-2xl">
          <form
            onSubmit={handleSaveProfile}
            className="p-5 rounded-2xl bg-[#130F1F] border border-white/10 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-white">Royal Profile</h2>

            <div>
              <label className="block text-xs font-medium text-[#B6ACC8] mb-1.5">Display Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09080D] border border-[#7C3AED]/30 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#B6ACC8] mb-1.5">Bio</label>
              <textarea
                rows={3}
                maxLength={180}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full p-3.5 rounded-xl bg-[#09080D] border border-[#7C3AED]/30 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[44px] rounded-xl bg-[#7C3AED] hover:bg-[#9333EA] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </form>

          {/* Standalone Sign Out Card */}
          <div className="p-5 rounded-2xl bg-[#130F1F] border border-rose-500/30">
            <button
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[46px] rounded-xl bg-rose-950/70 hover:bg-rose-900 border border-rose-500/50 text-rose-200 text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg"
            >
              <LogOut className="w-4 h-4 text-rose-400" />
              Sign Out / Switch Account
            </button>
          </div>
        </div>
      )}

      {showPersonalPage && (
        <PersonalPageModal member={user} isSelf onClose={() => setShowPersonalPage(false)} />
      )}
    </div>
  );
};
