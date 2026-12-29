import { useState } from 'react';
import { Download, Smartphone, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full' | 'sidebar';
  showFallbackAlways?: boolean;
}

export function PWAInstallButton({
  variant = 'compact',
  showFallbackAlways = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  if (!isInstallable && !isIOS && !showFallbackAlways) {
    return null;
  }

  const label = isInstallable
    ? 'Install Kuda App'
    : isIOS
      ? 'Install on iPhone'
      : 'Install App';

  const buttonClass =
    variant === 'full'
      ? 'w-full py-3.5 px-4 rounded-xl bg-[#1E1826] border border-[#2F253C] hover:bg-[#2A2135] text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap'
      : variant === 'sidebar'
        ? 'w-full px-3.5 py-2.5 rounded-xl bg-[#1A1421] border border-[#2C2436] hover:bg-[#241C2E] text-[#E6E2EE] text-xs font-semibold flex items-center gap-2.5 whitespace-nowrap'
        : 'px-3 py-1.5 rounded-lg bg-[#241C2E] border border-[#32283F] hover:bg-[#31263F] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0';

  return (
    <>
      <button type="button" onClick={() => void handleAction()} className={buttonClass}>
        {isIOS && !isInstallable ? (
          <Smartphone className="w-4 h-4 shrink-0 text-[#C4A1FF]" />
        ) : (
          <Download className="w-4 h-4 shrink-0 text-[#C4A1FF]" />
        )}
        <span>{label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-sm bg-[#16111B] border border-[#2C2436] rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Kuda app icon"
                  className="w-11 h-11 rounded-xl shrink-0"
                />
                <div>
                  <h2 id="pwa-guide-title" className="text-base font-bold text-white">
                    {isIOS ? 'Install Kuda on iPhone' : 'Install Kuda App'}
                  </h2>
                  <p className="text-xs text-[#9A95A6]">Runs full-screen like a native app</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-[#9A95A6] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-sm text-[#D6D2DE] leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs text-[#C4A1FF] mt-0.5">1.</span>
                  <span>
                    Open this app in <strong>Safari</strong>, then tap the{' '}
                    <Share className="inline w-4 h-4 text-[#C4A1FF] mx-0.5 align-text-bottom" />{' '}
                    <strong>Share</strong> button.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs text-[#C4A1FF] mt-0.5">2.</span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs text-[#C4A1FF] mt-0.5">3.</span>
                  <span>
                    Tap <strong>Add</strong> in the top-right corner. Kuda now launches from your iPhone
                    Home Screen.
                  </span>
                </li>
              </ol>
            ) : isAndroid ? (
              <ol className="space-y-3 text-sm text-[#D6D2DE] leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs text-[#C4A1FF] mt-0.5">1.</span>
                  <span>
                    Open this app in <strong>Chrome</strong> (not inside an in-app preview browser).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs text-[#C4A1FF] mt-0.5">2.</span>
                  <span>
                    Tap the three-dot menu (<strong>⋮</strong>) in the top-right corner.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs text-[#C4A1FF] mt-0.5">3.</span>
                  <span>
                    Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <p className="text-sm text-[#D6D2DE] leading-relaxed">
                Open this URL directly in <strong>Chrome</strong> or <strong>Edge</strong> on desktop and
                click the install icon in the address bar, or open it on Android Chrome / iPhone Safari to
                add Kuda to your Home Screen.
              </p>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-3 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] text-white text-sm font-semibold"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
