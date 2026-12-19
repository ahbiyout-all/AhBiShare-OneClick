import React from 'react';
import { ExternalLink, FolderOpen, Trash2 } from 'lucide-react';
import { ActiveShare, LocalNetworkInfo } from '@/types/share';
import { resolveActiveShareUncPath } from '@/utils/connectionCode';
import { useI18n } from '@/i18n/I18nContext';

interface HostActiveSharesSectionProps {
  shares: ActiveShare[];
  netInfo: LocalNetworkInfo;
  nowMs: number;
  copiedCode: string | null;
  selectedRowPeerMap: Record<string, number>;
  formatRemainingTime: (expiresAt: string | undefined, nowMs: number, tx: (ko: string, en: string) => string) => {
    text: string;
    soon: boolean;
    expired: boolean;
  };
  onChangeRowPeer: (shareName: string, idx: number) => void;
  onCopy: (code: string, key: string) => void;
  onOpenFolder: (path: string) => Promise<void>;
  onRemoveShare: (shareName: string) => void;
}

export const HostActiveSharesSection: React.FC<HostActiveSharesSectionProps> = ({
  shares,
  netInfo,
  nowMs,
  copiedCode,
  selectedRowPeerMap,
  formatRemainingTime,
  onChangeRowPeer,
  onCopy,
  onOpenFolder,
  onRemoveShare,
}) => {
  const { tx } = useI18n();

  return (
    <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/60 overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          {tx('활성 공유폴더 목록', 'Active Shared Folders')} ({shares.length})
        </h3>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {tx('클라이언트 PC로 연결 코드를 복사해 공유를 시작하세요', 'Copy the connection code to a client PC to begin sharing')}
        </span>
      </div>

      {shares.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {tx(
              '아직 개설된 공유폴더가 없습니다. 위 양식에서 폴더를 지정하고 원클릭 공유폴더 개설을 실행하세요.',
              'No shared folders yet. Choose a folder above and run One-Click Host Share Setup.'
            )}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 px-6">{tx('공유 이름', 'Share Name')}</th>
                <th className="py-3 px-4">{tx('로컬 경로 / UNC', 'Local Path / UNC')}</th>
                <th className="py-3 px-4">{tx('인증 및 권한', 'Auth & Permission')}</th>
                <th className="py-3 px-4">{tx('생성 시각 / 만료 타이머', 'Created / Expiry Timer')}</th>
                <th className="py-3 px-6 text-right">{tx('작업', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {shares.map((share) => {
                const uncTarget = resolveActiveShareUncPath(share, netInfo.primaryIp);
                const ttlState = formatRemainingTime(share.expiresAt, nowMs, tx);
                const statusBadge = ttlState.expired
                  ? {
                      label: tx('만료됨', 'Expired'),
                      dotClass: 'bg-red-500',
                      badgeClass: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30',
                      title: tx('공유 만료 시간이 지났습니다', 'Share expiry time has passed'),
                    }
                  : ttlState.soon
                    ? {
                        label: tx('곧 만료', 'Expiring Soon'),
                        dotClass: 'bg-amber-500 animate-pulse',
                        badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
                        title: tx('5분 이내에 공유가 만료됩니다', 'Share will expire within 5 minutes'),
                      }
                    : {
                        label: tx('활성', 'Active'),
                        dotClass: 'bg-emerald-500',
                        badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
                        title: tx('정상적으로 공유가 활성화되어 있습니다', 'Share is active and healthy'),
                      };
                return (
                  <tr key={share.shareName} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-6 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <span>{share.shareName}</span>
                        <span
                          title={statusBadge.title}
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${statusBadge.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusBadge.dotClass}`} aria-hidden="true" />
                          <span>{statusBadge.label}</span>
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 tabular-data text-xs text-slate-600 dark:text-slate-300">
                      <div>{share.folderPath}</div>
                      <div className="text-slate-400">{share.uncPath}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {share.authMode === 'guest'
                        ? tx('무비밀번호', 'Passwordless')
                        : share.accessScope === 'multi_peer' && Array.isArray(share.allowedPeers) && share.allowedPeers.length > 0
                          ? tx(`팀원 ${share.allowedPeers.length}명 격리`, `${share.allowedPeers.length} Peers Isolated`)
                          : share.accessScope === 'single_peer' || share.strictSingleUser
                            ? tx(
                                `1:1 전용(${share.username}${share.intendedClientHost ? ` · ${share.intendedClientHost}` : ''})`,
                                `1:1 Isolated (${share.username}${share.intendedClientHost ? ` · ${share.intendedClientHost}` : ''})`
                              )
                            : tx(`보안(${share.username})`, `Secure (${share.username})`)}{' '}
                      · {share.permission === 'full' ? tx('전체 권한', 'Full Control') : tx('읽기 전용', 'Read Only')}
                    </td>
                    <td className="py-3 px-4 tabular-data text-xs whitespace-nowrap">
                      <div className="text-slate-500 dark:text-slate-400">{share.createdAt}</div>
                      <div
                        className={`font-semibold ${
                          ttlState.expired
                            ? 'text-red-600 dark:text-red-400'
                            : ttlState.soon
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {ttlState.text}
                      </div>
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {share.authMode === 'account' && Array.isArray(share.allowedPeers) && share.allowedPeers.length > 1 ? (
                          (() => {
                            const rowPeerIdx = Math.min(selectedRowPeerMap[share.shareName] || 0, share.allowedPeers.length - 1);
                            const rowPeer = share.allowedPeers[rowPeerIdx];
                            const rowCopyId = `row-${share.shareName}-${rowPeer.username}`;
                            return (
                              <div className="inline-flex items-center gap-1">
                                <select
                                  aria-label={tx(`${share.shareName} 팀원 코드 선택`, `Select peer code for ${share.shareName}`)}
                                  value={rowPeerIdx}
                                  onChange={(e) => onChangeRowPeer(share.shareName, Number(e.target.value))}
                                  className="max-w-[140px] px-2 py-1 text-xs tabular-data bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200"
                                >
                                  {share.allowedPeers.map((p, pIdx) => (
                                    <option key={p.id || p.username} value={pIdx}>
                                      {p.intendedClientHost ? `${p.intendedClientHost} · ` : ''}
                                      {p.username}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => onCopy(rowPeer.connectionCode || share.connectionCode, rowCopyId)}
                                  className={`ahbi-btn-secondary px-2.5 py-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 rounded-md cursor-pointer whitespace-nowrap ${copiedCode === rowCopyId ? 'ahbi-btn-success-pop' : ''}`}
                                >
                                  {copiedCode === rowCopyId ? tx('복사 완료', 'Copied') : tx('코드 복사', 'Copy Code')}
                                </button>
                              </div>
                            );
                          })()
                        ) : (
                          <button
                            type="button"
                            onClick={() => onCopy(share.connectionCode, `row-${share.shareName}`)}
                            className={`ahbi-btn-secondary px-2.5 py-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 rounded-md cursor-pointer ${copiedCode === `row-${share.shareName}` ? 'ahbi-btn-success-pop' : ''}`}
                          >
                            {copiedCode === `row-${share.shareName}` ? tx('복사 완료', 'Copied') : tx('코드 복사', 'Copy Code')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!uncTarget}
                          onClick={() => {
                            if (uncTarget) void onOpenFolder(uncTarget);
                          }}
                          title={
                            uncTarget
                              ? tx(`${uncTarget} UNC 경로를 Windows 탐색기에서 열기`, `Open ${uncTarget} in Windows Explorer`)
                              : tx('유효한 UNC 경로가 없습니다', 'No valid UNC path')
                          }
                          aria-label={tx(`${share.shareName} 탐색기에서 열기`, `Open ${share.shareName} in Explorer`)}
                          className="ahbi-btn-secondary px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-40 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {tx('탐색기에서 열기', 'Open in Explorer')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onOpenFolder(share.folderPath)}
                          className="ahbi-btn-icon-pop p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-md cursor-pointer"
                          title={tx('로컬 폴더 열기', 'Open Local Folder')}
                          aria-label={tx(`${share.shareName} 로컬 폴더 열기`, `Open ${share.shareName} local folder`)}
                        >
                          <FolderOpen className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveShare(share.shareName)}
                          className="ahbi-btn-danger p-1.5 text-slate-500 hover:text-red-500 rounded-md cursor-pointer"
                          title={tx('공유 해제', 'Remove Share')}
                          aria-label={tx(`${share.shareName} 공유 해제`, `Remove ${share.shareName} share`)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
