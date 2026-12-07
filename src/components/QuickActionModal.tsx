import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, PlusCircle, MinusCircle, Sliders, Users, PackagePlus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PageId } from '../types';

export function QuickActionModal() {
  const {
    isQuickActionOpen,
    setQuickActionOpen,
    navigateTo,
    hasFullEditAccess,
  } = useApp();

  if (!isQuickActionOpen) return null;

  const handleSelect = (page: PageId) => {
    setQuickActionOpen(false);
    navigateTo(page);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-xs">
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="bg-white border-t sm:border border-[#e4e1d8] rounded-t-2xl sm:rounded-2xl w-full max-w-md p-5 sm:p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#ece9e1]">
          <div>
            <span className="font-mono-fig text-[10px] uppercase tracking-wider text-[#163e2c] font-bold block">
              Quick Entry
            </span>
            <h3 className="font-serif text-lg font-bold text-[#111815]">
              Log to Mess Register
            </h3>
          </div>
          <button
            onClick={() => setQuickActionOpen(false)}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#55605b] hover:text-[#111815] hover:bg-[#f6f6f3] cursor-pointer transition-colors touch-manipulation"
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          <button
            onClick={() => handleSelect('log-purchase')}
            className="flex items-center gap-3 p-3.5 rounded-xl bg-[#ffffff] border border-[#e4e1d8] hover:border-[#163e2c]/40 hover:bg-[#f6faf7] active:scale-[0.99] text-left transition-all cursor-pointer touch-manipulation"
          >
            <div className="w-10 h-10 rounded-full bg-[#e7f1ec] text-[#163e2c] flex items-center justify-center shrink-0">
              <PlusCircle size={20} />
            </div>
            <div>
              <div className="text-sm font-bold text-[#111815]">Log a Purchase</div>
              <div className="text-xs text-[#55605b]">Add goods received and recalculate unit prices</div>
            </div>
          </button>

          <button
            onClick={() => handleSelect('log-usage')}
            className="flex items-center gap-3 p-3.5 rounded-xl bg-[#ffffff] border border-[#e4e1d8] hover:border-[#942426]/35 hover:bg-[#fcf6f6] active:scale-[0.99] text-left transition-all cursor-pointer touch-manipulation"
          >
            <div className="w-10 h-10 rounded-full bg-[#faeaea] text-[#942426] flex items-center justify-center shrink-0">
              <MinusCircle size={20} />
            </div>
            <div>
              <div className="text-sm font-bold text-[#111815]">Log Meal Usage</div>
              <div className="text-xs text-[#55605b]">Deduct breakfast, lunch, or dinner staples</div>
            </div>
          </button>

          <button
            onClick={() => handleSelect('adjustment')}
            className="flex items-center gap-3 p-3.5 rounded-xl bg-[#ffffff] border border-[#e4e1d8] hover:border-[#163e2c]/40 hover:bg-[#f6faf7] active:scale-[0.99] text-left transition-all cursor-pointer touch-manipulation"
          >
            <div className="w-10 h-10 rounded-full bg-[#f2efe8] text-[#111815] flex items-center justify-center shrink-0">
              <Sliders size={20} />
            </div>
            <div>
              <div className="text-sm font-bold text-[#111815]">Stock Adjustment</div>
              <div className="text-xs text-[#55605b]">Stamp physical count correction with reason</div>
            </div>
          </button>

          <button
            onClick={() => handleSelect('headcount')}
            className="flex items-center gap-3 p-3.5 rounded-xl bg-[#ffffff] border border-[#e4e1d8] hover:border-[#163e2c]/40 hover:bg-[#f6faf7] active:scale-[0.99] text-left transition-all cursor-pointer touch-manipulation"
          >
            <div className="w-10 h-10 rounded-full bg-[#e7f1ec] text-[#163e2c] flex items-center justify-center shrink-0">
              <Users size={20} />
            </div>
            <div>
              <div className="text-sm font-bold text-[#111815]">Daily Headcount</div>
              <div className="text-xs text-[#55605b]">Record student &amp; guest attendance</div>
            </div>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
