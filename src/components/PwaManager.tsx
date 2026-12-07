import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useApp } from '../context/AppContext';
import {
  isStandalonePwa,
  subscribeInstallAvailability,
  getDeferredInstallPrompt,
  triggerPwaInstall,
} from '../lib/pwa';

let activeSwRegistration: ServiceWorkerRegistration | undefined;
let visibilityListenerAttached = false;

function registerVisibilityUpdateCheck(registration: ServiceWorkerRegistration | undefined) {
  if (!registration) return;
  activeSwRegistration = registration;
  if (visibilityListenerAttached || typeof window === 'undefined') return;
  visibilityListenerAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine && activeSwRegistration) {
      void activeSwRegistration.update();
    }
  });
}

export function usePwaInstall() {
  const [canInstall, setCanInstall] = useState(false);
  const [isInstalled, setIsInstalled] = useState(() => isStandalonePwa());

  useEffect(() => {
    const sync = () => {
      const installed = isStandalonePwa();
      setIsInstalled(installed);
      setCanInstall(!installed && getDeferredInstallPrompt() !== null);
    };
    sync();
    const unsub = subscribeInstallAvailability(sync);
    const mq = window.matchMedia?.('(display-mode: standalone)');
    mq?.addEventListener?.('change', sync);
    return () => {
      unsub();
      mq?.removeEventListener?.('change', sync);
    };
  }, []);

  return { canInstall, isInstalled, triggerInstall: triggerPwaInstall };
}

export function useOnlineStatus(): boolean {
  const { profile, refreshDataFromSupabase } = useApp();
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const handleOffline = () => setIsOnline(false);
    const handleOnline = () => {
      setIsOnline(true);
      if (profile) {
        void refreshDataFromSupabase();
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [profile, refreshDataFromSupabase]);

  return isOnline;
}

export function PwaOfflineNotice({ isOnline }: { isOnline: boolean }) {
  if (isOnline) return null;
  return (
    <div
      id="pwa-offline-banner"
      role="status"
      className="no-print bg-[#1f2924] text-[#f7f9f7] border-b border-[#163e2c] px-4 py-2 text-xs font-medium flex items-center justify-center gap-2"
    >
      <WifiOff size={14} className="text-[#f5b971] shrink-0" />
      <span>
        You are offline — live database sync is paused. Reconnect before saving or loading entries.
      </span>
    </div>
  );
}

export function PwaManager({ showOfflineBanner = true }: { showOfflineBanner?: boolean }) {
  const { profile, unsavedDraftLabels, showToast } = useApp();
  const isOnline = useOnlineStatus();
  const { canInstall, triggerInstall } = usePwaInstall();
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      registerVisibilityUpdateCheck(registration);
    },
  });

  useEffect(() => {
    const onPrompt = () => setNeedRefresh(true);
    window.addEventListener('mess:pwa-need-refresh', onPrompt);
    return () => window.removeEventListener('mess:pwa-need-refresh', onPrompt);
  }, [setNeedRefresh]);

  const hasUnsavedDrafts = unsavedDraftLabels.length > 0;

  useEffect(() => {
    if (!hasUnsavedDrafts && confirmingDiscard) {
      setConfirmingDiscard(false);
    }
  }, [hasUnsavedDrafts, confirmingDiscard]);

  const handleInstall = async () => {
    const outcome = await triggerInstall();
    if (outcome === 'accepted') {
      showToast('Mess Register installed on your device.');
    }
  };

  const handleReloadClick = () => {
    if (hasUnsavedDrafts) {
      setConfirmingDiscard(true);
      return;
    }
    void updateServiceWorker(true);
  };

  const handleConfirmDiscardReload = () => {
    setConfirmingDiscard(false);
    void updateServiceWorker(true);
  };

  const dismissUpdateBanner = () => {
    setConfirmingDiscard(false);
    setNeedRefresh(false);
  };

  return (
    <>
      {showOfflineBanner && <PwaOfflineNotice isOnline={isOnline} />}

      {needRefresh && (
        <div
          id="pwa-update-banner"
          role="status"
          className={`no-print fixed top-3 right-3 sm:top-4 sm:right-4 z-50 max-w-sm bg-white border rounded-xl shadow-xl p-3.5 flex items-start gap-3 ${
            hasUnsavedDrafts
              ? 'border-[#e5c27b] border-l-4 border-l-[#b45309]'
              : 'border-[#cde0d6] border-l-4 border-l-[#163e2c]'
          }`}
        >
          <div
            className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
              hasUnsavedDrafts ? 'bg-[#fef3c7] text-[#b45309]' : 'bg-[#e7f1ec] text-[#163e2c]'
            }`}
          >
            {hasUnsavedDrafts ? <AlertTriangle size={15} /> : <RefreshCw size={15} />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-[#111815]">
              {confirmingDiscard && hasUnsavedDrafts
                ? 'Unsaved Edits Will Be Lost'
                : 'App Update Ready'}
            </p>
            <p className="text-[11px] text-[#55605b] mt-0.5 leading-snug">
              {confirmingDiscard && hasUnsavedDrafts
                ? `You have unsaved entries in ${unsavedDraftLabels.join(', ')}. Save or reset first, or discard them to update now.`
                : hasUnsavedDrafts
                  ? `Unsaved entries in ${unsavedDraftLabels.join(', ')} — save or reset before reloading.`
                  : 'A newer version of Mess Register is ready. Reload to apply the update.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-2.5">
              {confirmingDiscard && hasUnsavedDrafts ? (
                <>
                  <button
                    type="button"
                    id="pwa-keep-editing-btn"
                    onClick={dismissUpdateBanner}
                    className="px-2.5 py-1 rounded-md bg-[#163e2c] text-white text-[11px] font-semibold hover:bg-[#0f2c1f] transition-colors cursor-pointer"
                  >
                    Keep Editing
                  </button>
                  <button
                    type="button"
                    id="pwa-confirm-discard-reload-btn"
                    onClick={handleConfirmDiscardReload}
                    className="px-2.5 py-1 rounded-md bg-[#942426] text-white text-[11px] font-semibold hover:bg-[#7d1e20] transition-colors cursor-pointer"
                  >
                    Discard &amp; Update
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    id="pwa-reload-btn"
                    onClick={handleReloadClick}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      hasUnsavedDrafts
                        ? 'bg-[#fef3c7] text-[#92400e] border border-[#e5c27b] hover:bg-[#fde68a]'
                        : 'bg-[#163e2c] text-white hover:bg-[#0f2c1f]'
                    }`}
                  >
                    Reload &amp; Update
                  </button>
                  <button
                    type="button"
                    onClick={dismissUpdateBanner}
                    className="px-2 py-1 rounded-md text-[11px] font-medium text-[#55605b] hover:bg-[#f2f5f3] transition-colors cursor-pointer"
                  >
                    Later
                  </button>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss update notification"
            onClick={dismissUpdateBanner}
            className="text-[#55605b] hover:text-[#111815] p-0.5 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {!profile && canInstall && (
        <div className="no-print fixed bottom-4 right-4 z-40">
          <button
            type="button"
            id="pwa-signin-install-btn"
            onClick={handleInstall}
            className="px-3.5 py-2 rounded-xl bg-[#163e2c] text-[#f7f9f7] text-xs font-semibold shadow-lg hover:bg-[#0f2c1f] transition-colors flex items-center gap-2 cursor-pointer"
          >
            <Download size={14} className="text-[#a3d8be]" />
            <span>Install Mess Register</span>
          </button>
        </div>
      )}
    </>
  );
}
