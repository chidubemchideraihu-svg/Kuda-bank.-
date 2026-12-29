import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-0 left-0 right-0 z-50 bg-[#92400E] text-white px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] text-xs font-semibold flex items-center justify-center gap-2"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>You are offline — reconnect to sync live balances and transfers.</span>
    </div>
  );
}
