<button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] rounded-xl bg-[#7C3AED] hover:bg-[#9333EA] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Profile'}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[44px] rounded-xl bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-sm font-semibold inline-flex items-center justify-center gap-2 mt-3"
          >
            <LogOut className="w-4 h-4" />
            Sign Out / Switch Account
          </button>
