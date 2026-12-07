import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  LayoutDashboard,
  Package,
  PlusCircle,
  MinusCircle,
  Sliders,
  Plus,
  CalendarDays,
  Users,
  FileText,
  ShieldCheck,
  UserCheck,
  UserPlus,
  LogOut,
  Menu,
  X,
  Clock,
  BookOpen,
  Database,
  RefreshCw,
  Receipt,
  Download,
  ArrowLeftRight,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PageId } from '../types';
import { usePwaInstall } from './PwaManager';

interface NavItemDef {
  id: PageId;
  label: string;
  icon: React.ComponentType<{ className?: string; size?: number }>;
  roles: string[];
  needs?: 'stock' | 'full';
  badge?: string;
}

const ALL_NAV_ITEMS: NavItemDef[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'incharge', 'coordinator'] },
  { id: 'ingredients', label: 'Ingredients & Stock', icon: Package, roles: ['admin', 'incharge', 'coordinator'] },
  { id: 'purchases', label: 'Purchase Register', icon: Receipt, roles: ['admin', 'incharge', 'coordinator'] },
  { id: 'log-purchase', label: 'Log a Purchase', icon: PlusCircle, roles: ['admin', 'coordinator'], needs: 'stock' },
  { id: 'log-usage', label: 'Log Meal Usage', icon: MinusCircle, roles: ['admin', 'coordinator'], needs: 'stock' },
  { id: 'adjustment', label: 'Stock Adjustment', icon: Sliders, roles: ['admin', 'coordinator'], needs: 'stock' },
  { id: 'daily-usage', label: 'Daily Stock Usage', icon: CalendarDays, roles: ['admin', 'incharge', 'coordinator'] },
  { id: 'headcount', label: 'Daily Headcount', icon: Users, roles: ['admin', 'incharge', 'coordinator'] },
  { id: 'report', label: 'Monthly Report', icon: FileText, roles: ['admin', 'incharge', 'coordinator'] },
  { id: 'stock-handover', label: 'Stock Handover', icon: ArrowLeftRight, roles: ['admin', 'incharge', 'coordinator'] },
  { id: 'audit-log', label: 'Audit Log', icon: ShieldCheck, roles: ['admin', 'incharge', 'coordinator'] },
  { id: 'coordinators', label: 'Manage Coordinators', icon: UserCheck, roles: ['admin'] },
  { id: 'create-account', label: 'Create Account', icon: UserPlus, roles: ['admin'] },
];

export function Navigation() {
  const {
    profile,
    accessLevel,
    roleLabel,
    currentPage,
    navigateTo,
    signOut,
    hasStockEditAccess,
    hasFullEditAccess,
    setQuickActionOpen,
    setDatabaseModalOpen,
    credentialSource,
    refreshDataFromSupabase,
    showToast,
  } = useApp();

  const [isDrawerOpen, setDrawerOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isSyncing, setIsSyncing] = useState(false);
  const { canInstall, isInstalled, triggerInstall } = usePwaInstall();

  const handleInstallApp = async () => {
    const outcome = await triggerInstall();
    if (outcome === 'accepted') {
      showToast('Mess Register installed on your device.');
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await refreshDataFromSupabase();
      showToast('Data synced successfully');
    } catch (error) {
      showToast('Failed to sync data', true);
    } finally {
      setIsSyncing(false);
    }
  };

  const visibleNav = ALL_NAV_ITEMS.filter((item) => {
    if (!profile) return item.id === 'dashboard' || item.id === 'ingredients';
    if (!item.roles.includes(profile.role)) return false;
    if (item.needs === 'stock' && profile.role === 'coordinator' && !hasStockEditAccess) return false;
    if (item.needs === 'full' && profile.role === 'coordinator' && !hasFullEditAccess) return false;
    return true;
  });

  const formattedDate = currentTime.toLocaleDateString('en-IN', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const formattedTime = currentTime.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <>
      {/* ================= DESKTOP SIDEBAR RAIL ================= */}
      <aside
        id="desktop-sidebar"
        className="hidden lg:flex w-[264px] flex-col shrink-0 border-r border-[#e4e1d8] bg-[#ffffff] sticky top-0 h-screen z-20 shadow-[1px_0_12px_rgba(17,24,21,0.03)]"
      >
        {/* Brand Header */}
        <div className="p-5 border-b border-[#ece9e1] bg-[#ffffff]">
          <div className="flex items-center gap-3 mb-2.5">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#163e2c] to-[#235d42] text-[#f7f9f7] flex items-center justify-center shadow-xs">
              <BookOpen size={18} />
            </div>
            <div>
              <span className="font-mono-fig text-[10px] uppercase tracking-widest text-[#163e2c] font-bold block leading-tight">
                Hostel Ledger
              </span>
              <h1 className="font-serif text-[17px] font-bold text-[#111815] leading-tight">
                Mess Register
              </h1>
            </div>
          </div>
          <div className="text-[11px] text-[#55605b] flex items-center gap-1.5 mt-2.5 bg-[#f6f6f3] border border-[#e4e1d8] px-2.5 py-1.5 rounded-lg">
            <Clock size={12} className="text-[#163e2c]" />
            <span className="font-mono-fig">{formattedDate}</span>
            <span className="font-mono-fig text-[#163e2c] font-semibold ml-auto">{formattedTime}</span>
          </div>
        </div>

        {/* Navigation links */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1 custom-scrollbar">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.id;
            return (
              <button
                key={item.id}
                id={`nav-btn-${item.id}`}
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] transition-all text-left group cursor-pointer ${
                  isActive
                    ? 'bg-[#163e2c] text-[#ffffff] shadow-xs font-semibold'
                    : 'text-[#2b3631] font-medium hover:bg-[#f2f5f3] hover:text-[#111815]'
                }`}
              >
                <div className="flex items-center justify-between w-full min-w-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      size={16}
                      className={isActive ? 'text-[#a3d8be]' : 'text-[#5b6761] group-hover:text-[#163e2c]'}
                    />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.badge && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${isActive ? 'bg-[#f7f9f7] text-[#163e2c]' : 'bg-[#942426] text-white'}`}>
                      {item.badge}
                    </span>
                  )}
                  {isActive && !item.badge && (
                    <motion.div
                      layoutId="active-pill-dot"
                      className="w-1.5 h-1.5 rounded-full bg-[#a3d8be]"
                      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                    />
                  )}
                </div>
              </button>
            );
          })}
        </nav>

        {/* Bottom User Profile card */}
        <div className="p-3.5 border-t border-[#ece9e1] bg-[#fafaf8]">
          <div className="flex items-center justify-between gap-2.5 mb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#e7f1ec] text-[#163e2c] border border-[#cde0d6] flex items-center justify-center text-xs font-bold shrink-0">
                {(profile?.name || 'G').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <span className="text-xs font-semibold text-[#111815] block truncate">
                  {profile ? profile.name : 'Guest Reader'}
                </span>
                <span className="text-[11px] text-[#55605b] block leading-tight truncate">
                  {roleLabel}
                </span>
              </div>
            </div>
            {accessLevel === 'grace' && (
              <span className="text-[9px] font-mono-fig px-1.5 py-0.5 rounded-md bg-[#faf3e8] text-[#9a6e32] border border-[#e7d5b8] font-bold uppercase">
                Grace
              </span>
            )}
          </div>

          {profile?.role === 'admin' && (
            <button
              type="button"
              onClick={() => setDatabaseModalOpen(true)}
              className={`w-full mb-2 px-2.5 py-1.5 text-[11px] font-medium border rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
                credentialSource === 'fallback'
                  ? 'bg-[#faeaea] border-[#f0c2c2] text-[#942426] hover:bg-[#f6dcdc]'
                  : 'bg-[#ffffff] border-[#e4e1d8] text-[#163e2c] hover:bg-[#e7f1ec]'
              }`}
              title="Click to check Supabase connection & diagnostics (Admin only)"
            >
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <Database size={12} className={credentialSource === 'fallback' ? 'text-[#942426]' : 'text-[#163e2c]'} />
                <span className="truncate">
                  {credentialSource === 'fallback' ? 'Default DB (Setup)' : 'Database Status'}
                </span>
              </div>
              <span className="text-[9px] font-mono-fig uppercase tracking-wider font-bold shrink-0 ml-1">
                {credentialSource === 'env' ? '.env' : credentialSource === 'custom' ? 'Custom' : 'Admin'}
              </span>
            </button>
          )}

          {canInstall && !isInstalled && (
            <button
              type="button"
              id="pwa-install-desktop-btn"
              onClick={handleInstallApp}
              className="w-full mb-2 px-2.5 py-1.5 text-[11px] font-semibold bg-[#e7f1ec] border border-[#cde0d6] text-[#163e2c] hover:bg-[#dcebe3] rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download size={12} />
              <span>Install App</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={handleSync}
              disabled={isSyncing}
              className="px-2 py-1.5 text-[11.5px] font-semibold bg-[#ffffff] border border-[#e4e1d8] hover:bg-[#e7f1ec] hover:border-[#b8d3c4] text-[#163e2c] rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              title="Sync data with database"
            >
              <RefreshCw size={12} className={isSyncing ? 'animate-spin' : ''} />
              <span>{isSyncing ? 'Syncing…' : 'Sync Data'}</span>
            </button>

            <button
              id="signout-desktop-btn"
              onClick={signOut}
              className="px-2 py-1.5 text-[11.5px] font-semibold bg-[#ffffff] border border-[#e4e1d8] hover:bg-[#faeaea] hover:text-[#942426] hover:border-[#e6b8b9] text-[#55605b] rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              title="Sign out of register"
            >
              <LogOut size={12} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* ================= MOBILE STICKY TOP HEADER ================= */}
      <header
        id="mobile-top-header"
        className="lg:hidden sticky top-0 z-30 bg-[#ffffff]/95 backdrop-blur-md border-b border-[#e4e1d8] px-4 py-2.5 flex items-center justify-between shadow-[0_1px_4px_rgba(17,24,21,0.04)]"
      >
        <div className="flex items-center gap-2.5">
          <button
            id="mobile-menu-toggle-btn"
            onClick={() => setDrawerOpen(true)}
            className="w-10 h-10 -ml-1 rounded-lg flex items-center justify-center text-[#111815] active:bg-[#f2f5f3] transition-colors"
            aria-label="Open navigation drawer"
          >
            <Menu size={20} />
          </button>
          <div
            onClick={() => navigateTo('dashboard')}
            className="cursor-pointer"
          >
            <span className="font-mono-fig text-[9px] uppercase tracking-widest text-[#163e2c] font-bold block leading-none">
              Hostel Ledger
            </span>
            <span className="font-serif text-base font-bold text-[#111815] leading-tight block">
              Mess Register
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            id="mobile-signout-btn"
            onClick={signOut}
            className="flex items-center gap-1.5 text-xs bg-[#fafaf8] border border-[#e4e1d8] px-2.5 py-1.5 rounded-full text-[#111815] font-medium active:bg-[#e7f1ec]"
            title="Sign out of register"
          >
            <LogOut size={13} className="text-[#942426]" />
            <span className="max-w-[85px] truncate font-medium">{profile?.name.split(' ')[0] || 'User'}</span>
          </button>
        </div>
      </header>

      {/* ================= MOBILE BOTTOM NAVIGATION BAR ================= */}
      <nav
        id="mobile-bottom-nav"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#ffffff]/95 backdrop-blur-md border-t border-[#e5e0d5] px-2 py-1 pb-safe flex items-center justify-around shadow-[0_-2px_8px_rgba(19,23,21,0.04)]"
      >
        {/* 1. Dashboard */}
        <button
          id="mobile-nav-dashboard"
          onClick={() => navigateTo('dashboard')}
          className={`flex flex-col items-center justify-center py-1.5 px-3 min-w-[56px] min-h-[48px] rounded-lg transition-colors relative touch-manipulation cursor-pointer ${
            currentPage === 'dashboard' ? 'text-[#193d2c]' : 'text-[#59635e]'
          }`}
        >
          <LayoutDashboard size={20} strokeWidth={currentPage === 'dashboard' ? 2.3 : 1.8} />
          <span className="text-[10px] mt-1 font-medium leading-none">Overview</span>
          {currentPage === 'dashboard' && (
            <motion.div
              layoutId="mobile-nav-indicator"
              className="absolute -top-1 w-6 h-0.5 bg-[#193d2c] rounded-full"
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            />
          )}
        </button>

        {/* 2. Stock */}
        <button
          id="mobile-nav-stock"
          onClick={() => navigateTo('ingredients')}
          className={`flex flex-col items-center justify-center py-1.5 px-3 min-w-[56px] min-h-[48px] rounded-lg transition-colors relative touch-manipulation cursor-pointer ${
            currentPage === 'ingredients' ? 'text-[#193d2c]' : 'text-[#59635e]'
          }`}
        >
          <Package size={20} strokeWidth={currentPage === 'ingredients' ? 2.3 : 1.8} />
          <span className="text-[10px] mt-1 font-medium leading-none">Stock</span>
          {currentPage === 'ingredients' && (
            <motion.div
              layoutId="mobile-nav-indicator"
              className="absolute -top-1 w-6 h-0.5 bg-[#193d2c] rounded-full"
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            />
          )}
        </button>

        {/* 3. Center Quick Action Trigger */}
        {hasStockEditAccess && (
          <button
            id="mobile-quick-action-fab"
            onClick={() => setQuickActionOpen(true)}
            className="flex flex-col items-center justify-center -mt-4 w-12 h-12 rounded-full bg-[#193d2c] text-[#f7f9f7] shadow-md active:scale-95 transition-transform touch-manipulation cursor-pointer"
            aria-label="Quick entry options"
          >
            <Plus size={24} strokeWidth={2.5} />
          </button>
        )}

        {/* 4. Headcount */}
        <button
          id="mobile-nav-usage"
          onClick={() => navigateTo('headcount')}
          className={`flex flex-col items-center justify-center py-1.5 px-3 min-w-[56px] min-h-[48px] rounded-lg transition-colors relative touch-manipulation cursor-pointer ${
            currentPage === 'headcount' ? 'text-[#193d2c]' : 'text-[#59635e]'
          }`}
        >
          <Users size={20} strokeWidth={currentPage === 'headcount' ? 2.3 : 1.8} />
          <span className="text-[10px] mt-1 font-medium leading-none">Headcount</span>
          {currentPage === 'headcount' && (
            <motion.div
              layoutId="mobile-nav-indicator"
              className="absolute -top-1 w-6 h-0.5 bg-[#193d2c] rounded-full"
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            />
          )}
        </button>

        {/* 5. More Drawer */}
        <button
          id="mobile-nav-more"
          onClick={() => setDrawerOpen(true)}
          className="flex flex-col items-center justify-center py-1.5 px-3 min-w-[56px] min-h-[48px] rounded-lg transition-colors relative text-[#59635e] touch-manipulation cursor-pointer"
        >
          <Menu size={20} />
          <span className="text-[10px] mt-1 font-medium leading-none">Menu</span>
        </button>
      </nav>

      {/* ================= MOBILE SLIDE-OUT DRAWER ================= */}
      <AnimatePresence>
        {isDrawerOpen && (
          <>
            <motion.div
              id="drawer-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.5 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 bg-black/60 z-40 lg:hidden"
            />
            <motion.div
              id="mobile-drawer"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 280 }}
              className="fixed inset-y-0 left-0 w-4/5 max-w-xs bg-[#ffffff] z-50 flex flex-col shadow-2xl border-r border-[#e5e0d5] lg:hidden"
            >
              {/* Drawer Header */}
              <div className="p-4 border-b border-[#e5e0d5] flex items-center justify-between bg-[#ffffff]">
                <div>
                  <span className="font-mono-fig text-[10px] uppercase tracking-wider text-[#193d2c] font-bold block">
                    Hostel Mess Ledger
                  </span>
                  <h2 className="font-serif text-lg font-bold text-[#131715]">Navigation Menu</h2>
                </div>
                <button
                  onClick={() => setDrawerOpen(false)}
                  className="w-8 h-8 rounded flex items-center justify-center text-[#59635e] hover:text-[#131715] active:bg-[#ffffff]"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Time display */}
              <div className="px-4 py-2 border-b border-[#e5e0d5] bg-[#ffffff] flex items-center justify-between text-xs font-mono-fig text-[#59635e]">
                <span>{formattedDate}</span>
                <span className="font-semibold text-[#193d2c]">{formattedTime}</span>
              </div>

              {/* Drawer Menu Items */}
              <div className="flex-1 overflow-y-auto p-3 space-y-1 custom-scrollbar">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentPage === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        navigateTo(item.id);
                        setDrawerOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors text-left ${
                        isActive
                          ? 'bg-[#163e2c] text-[#f7f9f7] font-semibold'
                          : 'text-[#111815] active:bg-[#f2f5f3]'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full min-w-0">
                        <div className="flex items-center gap-3">
                          <Icon size={18} className={isActive ? 'text-[#f7f9f7]' : 'text-[#59635e]'} />
                          <span>{item.label}</span>
                        </div>
                        {item.badge && (
                          <span className={`text-[10px] px-1.5 py-0.5 rounded-sm font-bold ${isActive ? 'bg-[#f7f9f7] text-[#193d2c]' : 'bg-[#942426] text-white'}`}>
                            {item.badge}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Drawer Footer with Profile */}
              <div className="p-4 border-t border-[#e5e0d5] bg-[#ffffff]">
                <div className="mb-3">
                  <span className="text-xs font-bold text-[#131715] block">
                    {profile?.name || 'Guest'}
                  </span>
                  <span className="text-[11px] text-[#59635e] block leading-tight">
                    {roleLabel}
                  </span>
                </div>
                {profile?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setDatabaseModalOpen(true);
                    }}
                    className={`w-full mb-2 px-2 py-2 text-xs font-medium border rounded flex items-center justify-between transition-colors cursor-pointer ${
                      credentialSource === 'fallback'
                        ? 'bg-[#faeaea] border-[#f0c2c2] text-[#942426]'
                        : 'bg-white border-[#e5e0d5] text-[#193d2c]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <Database size={13} className={credentialSource === 'fallback' ? 'text-[#942426]' : 'text-[#193d2c]'} />
                      <span>Database Status</span>
                    </div>
                    <span className="text-[9px] font-mono-fig uppercase tracking-wider font-bold">
                      {credentialSource === 'env' ? '.env' : credentialSource === 'custom' ? 'Custom' : 'Admin'}
                    </span>
                  </button>
                )}
                {canInstall && !isInstalled && (
                  <button
                    type="button"
                    id="pwa-install-mobile-btn"
                    onClick={() => {
                      setDrawerOpen(false);
                      void handleInstallApp();
                    }}
                    className="w-full mb-2 px-2 py-2 text-xs font-semibold bg-[#e7f1ec] border border-[#cde0d6] text-[#163e2c] rounded flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download size={13} />
                    <span>Install App</span>
                  </button>
                )}
                <button
                  onClick={handleSync}
                  disabled={isSyncing}
                  className="w-full mb-2 px-2 py-2 text-xs font-medium bg-[#ffffff] border border-[#e5e0d5] hover:bg-[#e6f0ea] text-[#193d2c] rounded flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={13} className={isSyncing ? 'animate-spin' : ''} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Data'}</span>
                </button>
                <button
                  onClick={() => {
                    setDrawerOpen(false);
                    signOut();
                  }}
                  className="w-full px-2 py-2 text-xs font-medium bg-white border border-[#e5e0d5] hover:bg-[#faeaea] hover:text-[#942426] text-[#59635e] rounded flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <LogOut size={13} />
                  <span>Sign Out</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
