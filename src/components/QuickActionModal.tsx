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

  const handleSelect = (page: PageId) => {
    setQuickActionOpen(false);
    navigateTo(page);
  };

  return (
    <AnimatePresence>
      {isQuickActionOpen && (
        <motion.div
          key="quick-action-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.2 } }}
          exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.18 } }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickActionOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#0d1612]/56"
        >
          <motion.div
            initial={{ y: 48, scaleX: 0.24, scaleY: 0.12, opacity: 0 }}
            animate={{
              y: [48, 8, 0],
              scaleX: [0.24, 0.72, 1],
              scaleY: [0.12, 0.96, 1],
              opacity: [0, 0.98, 1],
              transition: { duration: 0.38, times: [0, 0.45, 1], ease: [0.22, 1, 0.36, 1] },
            }}
            exit={{
              y: [0, 12, 56],
              scaleX: [1, 0.5, 0.16],
              scaleY: [1, 0.85, 0.08],
              opacity: [1, 0.9, 0],
              transition: { duration: 0.24, times: [0, 0.4, 1], ease: [0.55, 0.06, 0.68, 0.19] },
            }}
            style={{ transformOrigin: '50% 95%', willChange: 'transform, opacity' }}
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
        </motion.div>
      )}
    </AnimatePresence>
  );
}
