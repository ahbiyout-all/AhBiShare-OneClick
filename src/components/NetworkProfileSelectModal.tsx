import React, { useEffect } from 'react';
import { Shield, Home, Globe, X, CheckCircle2 } from 'lucide-react';
import { useI18n } from '@/i18n/I18nContext';

interface NetworkProfileSelectModalProps {
  isOpen: boolean;
  currentProfile: string;
  isApplying: boolean;
  onSelect: (category: 'Private' | 'Public') => void;
  onSkip: () => void;
}

export const NetworkProfileSelectModal: React.FC<NetworkProfileSelectModalProps> = ({
  isOpen,
  currentProfile,
  isApplying,
  onSelect,
  onSkip,
}) => {
  const { tx } = useI18n();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isApplying) onSkip();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isApplying, onSkip]);

  if (!isOpen) return null;

  return (
    <div
      id="network-profile-select-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="network-profile-select-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isApplying) onSkip();
      }}
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div>
              <h2 id="network-profile-select-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                {tx('네트워크 공유 설정(개인 / 공용) 선택', 'Select Network Profile (Private / Public)')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tx(
                  `현재 감지된 프로필: ${currentProfile || '미지정'} · 공유폴더·프린터 연결 전에 선택해 주세요.`,
                  `Detected profile: ${currentProfile || 'Unselected'} · Choose before sharing files or printers.`
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isApplying}
            onClick={onSkip}
            aria-label={tx('닫기', 'Close')}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-3">
          <button
            id="btn-select-profile-private"
            type="button"
            disabled={isApplying}
            onClick={() => onSelect('Private')}
            className="w-full text-left p-4 rounded-xl border-2 border-indigo-500/50 bg-indigo-50/70 dark:bg-indigo-950/35 hover:border-indigo-500 transition-colors cursor-pointer flex items-start gap-3.5 disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Home className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {tx('개인 네트워크 (Private) · 권장', 'Private Network · Recommended')}
                </span>
                <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {tx(
                  '사무실·가정 내부망용. 다른 PC 탐색, 공유폴더 및 공유 프린터 연결을 허용합니다.',
                  'For office or home LAN. Allows PC discovery, shared folders, and shared printers.'
                )}
              </p>
            </div>
          </button>

          <button
            id="btn-select-profile-public"
            type="button"
            disabled={isApplying}
            onClick={() => onSelect('Public')}
            className="w-full text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900/60 transition-colors cursor-pointer flex items-start gap-3.5 disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {tx('공용 네트워크 (Public)', 'Public Network')}
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {tx(
                  '카페·외부 Wi-Fi 등 공용망용. 기본 방화벽 보안을 유지해 외부 탐색을 차단합니다.',
                  'For public Wi-Fi. Keeps stricter firewall protection enabled.'
                )}
              </p>
            </div>
          </button>
        </div>

        <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isApplying
              ? tx('네트워크 프로필 적용 중...', 'Applying network profile...')
              : tx('언제든 OS 호환성 매트릭스에서 다시 바꿀 수 있습니다.', 'You can change this anytime in OS Matrix.')}
          </span>
          <button
            id="btn-skip-network-profile"
            type="button"
            disabled={isApplying}
            onClick={onSkip}
            className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
          >
            {tx('나중에 선택', 'Skip for now')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NetworkProfileSelectModal;
