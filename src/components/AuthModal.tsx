import React, { useState } from 'react';
import { Sparkles, Mail, Lock, User, LogIn, UserPlus, ShieldAlert } from 'lucide-react';
import { loginUser, registerUser } from '../services/api';
import type { UserProfile } from '../shared/types';

interface AuthModalProps {
  onSuccess: (user: UserProfile) => void;
  onNotify: (msg: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onSuccess, onNotify }) => {
  const [isLogin, setIsLogin] = useState(true);
  const [emailOrUsername, setEmailOrUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setErrorMessage(null);

    try {
      if (isLogin) {
        const res = await loginUser(emailOrUsername.trim(), password);
        onSuccess(res.user);
        onNotify(`Welcome back, ${res.user.displayName}!`);
      } else {
        const username = emailOrUsername.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (!username || username.length < 3) {
          throw new Error('Username must be at least 3 characters (letters, numbers, underscores).');
        }
        const res = await registerUser({
          username,
          email: `${username}@royaljutt.app`,
          password,
          displayName: displayName.trim() || username,
        });
        onSuccess(res.user);
        onNotify(`Account created successfully! Welcome to Royal Jutt.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed. Please check your details.';
      setErrorMessage(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-3xl bg-gradient-to-br from-[#1B122C] via-[#120D1F] to-[#0A0712] border border-[#D4AF37]/40 shadow-2xl p-6 sm:p-8 space-y-6 text-white">
        
        {/* Header Branding */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-[#D4AF37] to-[#F3CF65] p-0.5 shadow-lg shadow-[#D4AF37]/20 flex items-center justify-center">
            <div className="w-full h-full rounded-[14px] bg-[#09080D] flex items-center justify-center">
              <Sparkles className="w-7 h-7 text-[#F3CF65]" />
            </div>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#F3CF65] tracking-wide">ROYAL JUTT</h1>
          <p className="text-xs text-[#A89EC0]">Luxury Voice Lounges &amp; Royal Entertainment</p>
        </div>

        {/* Tab Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-[#0B0912] border border-white/10">
          <button
            type="button"
            onClick={() => { setIsLogin(true); setErrorMessage(null); }}
            className={`py-3 rounded-xl text-xs font-bold transition-all ${
              isLogin ? 'bg-[#D4AF37] text-[#09080D] shadow-md' : 'text-[#A89EC0] hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setIsLogin(false); setErrorMessage(null); }}
            className={`py-3 rounded-xl text-xs font-bold transition-all ${
              !isLogin ? 'bg-[#D4AF37] text-[#09080D] shadow-md' : 'text-[#A89EC0] hover:text-white'
            }`}
          >
            Create Account
          </button>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-950/50 border border-rose-500/50 text-xs text-rose-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          
          {!isLogin && (
            <div>
              <label className="block text-xs font-medium text-[#B6ACC8] mb-1.5">Display Name</label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A89EC0]" />
                <input
                  type="text"
                  required
                  placeholder="Enter your display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-[#09080D] border border-white/15 text-sm text-white placeholder-[#685F80] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#B6ACC8] mb-1.5">
              {isLogin ? 'Username or Email' : 'Choose Username'}
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A89EC0]" />
              <input
                type="text"
                required
                placeholder={isLogin ? 'Enter username or email' : 'e.g. jutt_king'}
                value={emailOrUsername}
                onChange={(e) => setEmailOrUsername(e.target.value)}
                className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-[#09080D] border border-white/15 text-sm text-white placeholder-[#685F80] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#B6ACC8] mb-1.5">Password</label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A89EC0]" />
              <input
                type="password"
                required
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-[#09080D] border border-white/15 text-sm text-white placeholder-[#685F80] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[50px] rounded-2xl bg-gradient-to-r from-[#D4AF37] via-[#F3CF65] to-[#D4AF37] text-[#09080D] font-extrabold text-sm shadow-xl hover:brightness-105 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
          >
            {isLogin ? (
              <>
                <LogIn className="w-4 h-4" /> {loading ? 'Signing In...' : 'Sign In to Royal Jutt'}
              </>
            ) : (
              <>
                <UserPlus className="w-4 h-4" /> {loading ? 'Creating Account...' : 'Create Royal Account'}
              </>
            )}
          </button>
        </form>

        <p className="text-[11px] text-center text-[#8E83A8]">
          By continuing, you agree to Royal Jutt entertainment terms &amp; virtual coin usage rules.
        </p>

      </div>
    </div>
  );
};
