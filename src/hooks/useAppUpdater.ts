import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAppVersion, isCapacitorNative } from '../services/api.ts';

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export interface AppUpdaterState {
  appName: string;
  packageId: string;
  currentVersion: string;
  remoteVersion: string | null;
  updateAvailable: boolean;
  dismissedBanner: boolean;
  checking: boolean;
  updating: boolean;
  isNativeApk: boolean;
  apkUrl: string | null;
  statusMessage: string;
  checkForUpdates: (manual?: boolean) => Promise<boolean>;
  applyUpdate: () => Promise<void>;
  dismissBanner: () => void;
}

export function useAppUpdater(): AppUpdaterState {
  const currentVersion =
    typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '1.1.0';
  const nativeApk = isCapacitorNative();

  const [remoteVersion, setRemoteVersion] = useState<string | null>(null);
  const [remoteVersionNewer, setRemoteVersionNewer] = useState(false);
  const [apkUrl, setApkUrl] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [dismissedBanner, setDismissedBanner] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const lastCheckAtRef = useRef(0);

  const checkForUpdates = useCallback(
    async (manual = false): Promise<boolean> => {
      if (checking) return false;
      const now = Date.now();
      if (!manual && now - lastCheckAtRef.current < 45_000) {
        return remoteVersionNewer && Boolean(apkUrl);
      }
      lastCheckAtRef.current = now;
      setChecking(true);
      if (manual) {
        setStatusMessage('Controllo versione APK in corso...');
      }

      let foundNewer = false;
      let resolvedApkUrl: string | null = apkUrl;
      let resolvedRemoteVersion: string | null = remoteVersion;

      try {
        const remote = await fetchAppVersion();
        if (remote) {
          resolvedRemoteVersion = remote.version;
          resolvedApkUrl = remote.apkUrl || null;
          setRemoteVersion(resolvedRemoteVersion);
          setApkUrl(resolvedApkUrl);

          const semverNewer = compareSemver(remote.version, currentVersion) > 0;
          setRemoteVersionNewer(semverNewer);
          if (semverNewer) {
            foundNewer = true;
            setDismissedBanner(false);
          }
        }
      } catch {
        if (manual) {
          setStatusMessage('Impossibile contattare il server per verificare l’APK.');
        }
        setChecking(false);
        return false;
      }

      setChecking(false);

      if (foundNewer) {
        setStatusMessage(
          resolvedApkUrl
            ? `Nuovo APK VELTRIX v${resolvedRemoteVersion} disponibile! Scaricalo e installalo sopra l'app attuale senza disinstallare.`
            : `Nuovo APK VELTRIX v${resolvedRemoteVersion} disponibile: installa il nuovo file .apk sopra com.VELTRIX.com senza disinstallare.`,
        );
      } else if (manual) {
        setStatusMessage(`VELTRIX APK v${currentVersion} è già all'ultima versione.`);
      }

      return foundNewer;
    },
    [apkUrl, checking, currentVersion, remoteVersion, remoteVersionNewer],
  );

  // Controllo automatico in background attivo solo su APK Android nativo
  useEffect(() => {
    if (!nativeApk) return;

    const bootTimer = window.setTimeout(() => {
      void checkForUpdates(false);
    }, 2800);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates(false);
      }
    };
    const interval = window.setInterval(() => {
      void checkForUpdates(false);
    }, 15 * 60 * 1000);

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearTimeout(bootTimer);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [checkForUpdates, nativeApk]);

  const applyUpdate = useCallback(async () => {
    if (updating) return;
    setUpdating(true);

    if (apkUrl) {
      setStatusMessage(
        'Download APK avviato: installalo sopra VELTRIX senza disinstallare per mantenere tutti i dati.',
      );
      const link = document.createElement('a');
      link.href = apkUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } else {
      setStatusMessage(
        'Nessun link APK diretto configurato sul server: installa manualmente il nuovo APK com.VELTRIX.com sopra l’app esistente.',
      );
    }

    setUpdating(false);
  }, [apkUrl, updating]);

  const updateAvailable = nativeApk && remoteVersionNewer && Boolean(apkUrl);

  return {
    appName: 'VELTRIX',
    packageId: 'com.VELTRIX.com',
    currentVersion,
    remoteVersion,
    updateAvailable,
    dismissedBanner,
    checking,
    updating,
    isNativeApk: nativeApk,
    apkUrl,
    statusMessage,
    checkForUpdates,
    applyUpdate,
    dismissBanner: () => setDismissedBanner(true),
  };
}
