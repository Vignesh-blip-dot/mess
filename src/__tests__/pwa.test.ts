import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

function createFakeWindow(standalone = false) {
  const listeners = new Map<string, Array<(ev: any) => void>>();
  return {
    addEventListener(type: string, fn: (ev: any) => void) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    dispatch(type: string, ev: any = {}) {
      for (const fn of listeners.get(type) || []) fn(ev);
    },
    matchMedia(query: string) {
      return { matches: query.includes('standalone') ? standalone : false };
    },
    navigator: { standalone: false },
  };
}

describe('PWA install prompt & service worker config', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('captures beforeinstallprompt once and clears deferred prompt after installation', async () => {
    const fakeWin = createFakeWindow(false);
    vi.stubGlobal('window', fakeWin);
    vi.stubGlobal('navigator', fakeWin.navigator);

    const pwa = await import('../lib/pwa');
    let changes = 0;
    const unsub = pwa.subscribeInstallAvailability(() => {
      changes++;
    });

    const preventDefault = vi.fn();
    const prompt = vi.fn().mockResolvedValue(undefined);
    fakeWin.dispatch('beforeinstallprompt', {
      preventDefault,
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    });

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(pwa.getDeferredInstallPrompt()).not.toBeNull();
    expect(changes).toBe(1);

    const outcome = await pwa.triggerPwaInstall();
    expect(outcome).toBe('accepted');
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(pwa.getDeferredInstallPrompt()).toBeNull();
    expect(await pwa.triggerPwaInstall()).toBe('unavailable');
    unsub();
  });

  it('detects standalone PWA mode cleanly', async () => {
    const fakeWin = createFakeWindow(true);
    vi.stubGlobal('window', fakeWin);
    vi.stubGlobal('navigator', fakeWin.navigator);
    const pwa = await import('../lib/pwa');
    expect(pwa.isStandalonePwa()).toBe(true);
  });

  it('keeps VitePWA configured for prompt updates and NetworkOnly Supabase/Gemini calls', () => {
    const viteConfig = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
    expect(viteConfig).toContain("registerType: 'prompt'");
    expect(viteConfig).toContain('supabase');
    expect(viteConfig).toContain('generativelanguage');
    expect(viteConfig).toContain("handler: 'NetworkOnly'");
  });

  it('never writes operational stock, transactions, or audit logs to localStorage in AppContext', () => {
    const appCtx = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
    expect(appCtx).not.toMatch(/localStorage\.(get|set)Item\(\s*['"]mess_(ingredients|transactions|summaries|daily_remarks|audit_logs|assignments|all_profiles)['"]/);
    expect(appCtx).toContain('clearSessionOnSignOut');
    expect(appCtx).toContain('clearLedgerBrowserStorage');
  });

  it('blocks one-tap reload in PwaManager whenever unsaved drafts exist', () => {
    const pwaMgr = readFileSync(new URL('../components/PwaManager.tsx', import.meta.url), 'utf8');
    expect(pwaMgr).toContain('if (hasUnsavedDrafts)');
    expect(pwaMgr).toContain('setConfirmingDiscard(true)');
    expect(pwaMgr).toContain('pwa-confirm-discard-reload-btn');
  });
});
