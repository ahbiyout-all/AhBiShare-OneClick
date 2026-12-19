import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, RefreshCw, Check } from 'lucide-react';
import { Port445ProbeResult, probeHostPort445 } from '@/services/fieldToolsBridge';
import { useI18n } from '@/i18n/I18nContext';

interface Port445ProbeBarProps {
  targetHost: string;
  autoProbe?: boolean;
  onResult?: (result: Port445ProbeResult | null) => void;
  className?: string;
}

function isProbeCandidate(raw: string): boolean {
  const clean = raw.trim().replace(/^[\\/]+|[\\/]+$/g, '').split('\\')[0].trim();
  if (!clean || clean.length < 3 || /\s/.test(clean)) return false;
  return /^[a-zA-Z0-9.-]+$/.test(clean);
}

export const Port445ProbeBar: React.FC<Port445ProbeBarProps> = ({
  targetHost,
  autoProbe = true,
  onResult,
  className = '',
}) => {
  const { tx } = useI18n();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<Port445ProbeResult | null>(null);
  const seqRef = useRef(0);
  const lastProbedHostRef = useRef('');

  const runProbe = useCallback(
    async (hostOverride?: string) => {
      const host = (hostOverride ?? targetHost).trim().replace(/^[\\/]+|[\\/]+$/g, '').split('\\')[0].trim();
      if (!isProbeCandidate(host)) {
        setResult(null);
        onResult?.(null);
        return;
      }
      const seq = ++seqRef.current;
      setChecking(true);
      try {
        const res = await probeHostPort445(host, 1500);
        if (seq !== seqRef.current) return;
        lastProbedHostRef.current = host.toLowerCase();
        setResult(res);
        onResult?.(res);
      } finally {
        if (seq === seqRef.current) {
          setChecking(false);
        }
      }
    },
    [targetHost, onResult]
  );

  useEffect(() => {
    if (!autoProbe) return;
    const clean = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '').split('\\')[0].trim();
    if (!isProbeCandidate(clean)) {
      setResult(null);
      lastProbedHostRef.current = '';
      onResult?.(null);
      return;
    }
    if (lastProbedHostRef.current === clean.toLowerCase()) return;
    const timer = window.setTimeout(() => {
      void runProbe(clean);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [targetHost, autoProbe, runProbe, onResult]);

  const cleanHost = targetHost.trim().replace(/^[\\/]+|[\\/]+$/g, '').split('\\')[0].trim();
  const canProbe = isProbeCandidate(cleanHost);

  return (
    <div
      id="client-port445-probe-bar"
      className={`px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs transition-colors ${
        !result || result.unsupportedInBrowser
          ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-600 dark:text-slate-400'
          : result.reachable
            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
            : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
      } ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {checking ? (
          <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
        ) : result?.reachable ? (
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 ahbi-check-draw" />
        ) : result && !result.unsupportedInBrowser ? (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        ) : (
          <Activity className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        )}

        <div className="min-w-0 truncate tabular-data">
          {checking ? (
            <span>{tx(`TCP 445 포트·응답속도 점검 중 (${cleanHost})...`, `Probing TCP 445 & latency (${cleanHost})...`)}</span>
          ) : !canProbe ? (
            <span>{tx('IP 또는 호스트명을 입력하면 연결 전 TCP 445 포트와 응답속도를 자동 점검합니다.', 'Enter a host IP/name to auto-check TCP 445 and latency before connecting.')}</span>
          ) : !result ? (
            <span>{tx(`TCP 445 사전 점검 대기 (${cleanHost})`, `Ready to probe TCP 445 (${cleanHost})`)}</span>
          ) : result.unsupportedInBrowser ? (
            <span>{result.error}</span>
          ) : result.reachable ? (
            <span>
              {tx(
                `TCP 445 열림 · 응답 ${result.latencyMs ?? 1}ms${result.resolvedIp && result.resolvedIp !== result.targetHost ? ` (${result.resolvedIp})` : ''}`,
                `TCP 445 open · ${result.latencyMs ?? 1}ms RTT${result.resolvedIp && result.resolvedIp !== result.targetHost ? ` (${result.resolvedIp})` : ''}`
              )}
            </span>
          ) : (
            <span>
              {tx(`TCP 445 응답 없음`, `TCP 445 unreachable`)}
              {result.error ? ` · ${result.error}` : ''}
            </span>
          )}
        </div>
      </div>

      <button
        id="btn-probe-port-445"
        type="button"
        disabled={!canProbe || checking}
        onClick={() => void runProbe(cleanHost)}
        className={`ahbi-btn-secondary ahbi-btn-icon-spin px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50 ${
          checking ? 'ahbi-btn-busy' : ''
        }`}
      >
        {checking ? (
          <span className="ahbi-btn-spinner ahbi-btn-spinner-sm ahbi-btn-spinner-dark" aria-hidden="true" />
        ) : (
          <RefreshCw className="w-3 h-3" />
        )}
        <span>{checking ? tx('점검 중', 'Probing') : tx('445 점검', 'Probe 445')}</span>
      </button>
    </div>
  );
};
