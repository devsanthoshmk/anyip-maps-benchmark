'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import {
  RunIndexManifest,
  RunIndexItem,
  RunSummary,
  PairVarianceItem,
} from '@/lib/types';
import {
  formatNumber,
  formatPercent,
  formatDuration,
  formatDataVolume,
} from '@/lib/utils';

const MANIFEST_URL =
  'https://raw.githubusercontent.com/devsanthoshmk/anyip-maps-benchmark/main/docs/public-runs/index.json';

function resolveRelativeUrl(baseUrl: string, relativePath: string): string {
  try {
    return new URL(relativePath, baseUrl).toString();
  } catch {
    const lastSlash = baseUrl.lastIndexOf('/');
    const dir = lastSlash !== -1 ? baseUrl.slice(0, lastSlash + 1) : baseUrl;
    return `${dir}${relativePath.replace(/^\//, '')}`;
  }
}

function getInitialRunId(runs: RunIndexItem[]): string {
  if (typeof window === 'undefined' || !runs.length) return runs[0]?.id || '';

  const params = new URLSearchParams(window.location.search);
  const benchParam = params.get('bench') || params.get('run');
  if (benchParam) {
    const matched = runs.find(
      (r) =>
        String(r.number) === benchParam ||
        r.id === benchParam ||
        r.path.includes(benchParam)
    );
    if (matched) return matched.id;
  }

  const hash = window.location.hash.replace(/^#\/?/, '').replace(/^bench-?/, '');
  if (hash) {
    const matched = runs.find(
      (r) =>
        String(r.number) === hash ||
        r.id === hash ||
        r.path.includes(hash)
    );
    if (matched) return matched.id;
  }

  const pathMatch = window.location.pathname.match(/\/(?:bench\/)?(\d+)\/?$/);
  if (pathMatch) {
    const benchNum = pathMatch[1];
    const matched = runs.find((r) => String(r.number) === benchNum);
    if (matched) return matched.id;
  }

  return runs[0].id;
}

function getCountryName(code: string): string {
  const names: Record<string, string> = {
    IN: 'India',
    US: 'United States',
    GB: 'United Kingdom',
    DE: 'Germany',
    FR: 'France',
    CA: 'Canada',
    AU: 'Australia',
    JP: 'Japan',
    BR: 'Brazil',
    SG: 'Singapore',
  };
  return names[code.toUpperCase()] || code.toUpperCase();
}

export default function BenchmarkPage() {
  const [manifest, setManifest] = useState<RunIndexManifest | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [runsById, setRunsById] = useState<Record<string, RunSummary>>({});
  const [loadingManifest, setLoadingManifest] = useState(true);
  const [loadingRun, setLoadingRun] = useState(false);
  const [loadingOverall, setLoadingOverall] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedRunIdRef = useRef<string | null>(null);
  selectedRunIdRef.current = selectedRunId;

  const fetchSingleRun = useCallback(async (runItem: RunIndexItem): Promise<RunSummary> => {
    const runUrl = resolveRelativeUrl(MANIFEST_URL, runItem.path);
    const res = await fetch(runUrl, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`Failed to load run ${runItem.id} (${res.status})`);
    }
    return (await res.json()) as RunSummary;
  }, []);

  // Fetch index manifest and dynamically load all published runs for Overall Summary
  const loadManifestAndRuns = useCallback(async () => {
    setLoadingManifest(true);
    setLoadingOverall(true);
    setError(null);

    try {
      const res = await fetch(MANIFEST_URL, { cache: 'no-cache' });
      if (!res.ok) {
        throw new Error(`Failed to load benchmark index (${res.status})`);
      }
      const data: RunIndexManifest = await res.json();
      setManifest(data);
      setLoadingManifest(false);

      if (!data.runs || data.runs.length === 0) {
        setLoadingOverall(false);
        return;
      }

      const currentSelected = selectedRunIdRef.current;
      const targetId =
        currentSelected && data.runs.some((r) => r.id === currentSelected)
          ? currentSelected
          : getInitialRunId(data.runs);

      setSelectedRunId(targetId);
      setLoadingRun(true);

      await Promise.allSettled(
        data.runs.map(async (runItem) => {
          try {
            const summary = await fetchSingleRun(runItem);
            setRunsById((prev) => ({ ...prev, [runItem.id]: summary }));
            if (runItem.id === targetId || runItem.id === selectedRunIdRef.current) {
              setLoadingRun(false);
            }
          } catch (err: any) {
            console.error(`Failed to fetch run data for ${runItem.id}:`, err);
            if (runItem.id === targetId || runItem.id === selectedRunIdRef.current) {
              setError(err?.message || `Failed to load run ${runItem.id}`);
              setLoadingRun(false);
            }
          }
        })
      );
    } catch (err: any) {
      console.error('Failed to fetch manifest:', err);
      setError(err?.message || 'Could not connect to benchmark data');
    } finally {
      setLoadingManifest(false);
      setLoadingRun(false);
      setLoadingOverall(false);
    }
  }, [fetchSingleRun]);

  useEffect(() => {
    loadManifestAndRuns();
  }, [loadManifestAndRuns]);

  const activeRunItem = useMemo(() => {
    return manifest?.runs?.find((r) => r.id === selectedRunId) || null;
  }, [manifest, selectedRunId]);

  const runData = useMemo(() => {
    if (!selectedRunId) return null;
    return runsById[selectedRunId] || null;
  }, [runsById, selectedRunId]);

  // Fallback fetch if user selects a run that wasn't cached yet
  useEffect(() => {
    if (!activeRunItem || runsById[activeRunItem.id] || loadingOverall) return;
    let cancelled = false;
    setLoadingRun(true);
    setError(null);

    fetchSingleRun(activeRunItem)
      .then((summary) => {
        if (!cancelled) {
          setRunsById((prev) => ({ ...prev, [activeRunItem.id]: summary }));
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err?.message || `Failed to load run ${activeRunItem.id}`);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingRun(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeRunItem, runsById, loadingOverall, fetchSingleRun]);

  const handleSelectRun = useCallback((runItem: RunIndexItem) => {
    setError(null);
    setSelectedRunId(runItem.id);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      const benchRef = runItem.number !== undefined ? String(runItem.number) : runItem.id;
      url.searchParams.set('bench', benchRef);
      window.history.pushState({ runId: runItem.id }, '', url.toString());
    }
  }, []);

  useEffect(() => {
    const onLocationChange = () => {
      if (!manifest?.runs?.length) return;
      const targetId = getInitialRunId(manifest.runs);
      if (targetId && targetId !== selectedRunId) {
        setSelectedRunId(targetId);
      }
    };
    window.addEventListener('popstate', onLocationChange);
    window.addEventListener('hashchange', onLocationChange);
    return () => {
      window.removeEventListener('popstate', onLocationChange);
      window.removeEventListener('hashchange', onLocationChange);
    };
  }, [manifest, selectedRunId]);

  const rankedRuns = useMemo(() => {
    if (!manifest?.runs) return [];
    return [...manifest.runs].sort((a, b) => (b.number ?? 0) - (a.number ?? 0));
  }, [manifest]);

  const groupedRuns = useMemo(() => {
    const fullTelemetry: Array<{ item: RunIndexItem; benchNum: number }> = [];
    const scraperOnly: Array<{ item: RunIndexItem; benchNum: number }> = [];

    rankedRuns.forEach((item, index) => {
      const benchNum = item.number ?? rankedRuns.length - index;
      const summary = runsById[item.id];
      if (summary?.sticky_continuity && summary?.variance) {
        fullTelemetry.push({ item, benchNum });
      } else {
        scraperOnly.push({ item, benchNum });
      }
    });

    return { fullTelemetry, scraperOnly };
  }, [rankedRuns, runsById]);

  // Dynamically aggregated overall metrics across all runs in the manifest
  const overallStats = useMemo(() => {
    if (!manifest?.runs?.length) return null;

    const loadedRuns = manifest.runs
      .map((item) => runsById[item.id])
      .filter((r): r is RunSummary => Boolean(r && r.totals));

    if (loadedRuns.length === 0) return null;

    let totalPlaces = 0;
    let totalQueries = 0;
    let successfulQueries = 0;
    let totalRequests = 0;
    let okRequests = 0;
    let consentRequests = 0;
    let hardBlocks = 0;
    let softBlocks = 0;
    let totalElapsedS = 0;
    let totalWireMb = 0;
    let wireReportedRuns = 0;
    let totalAccountBytes = 0;
    let accountMeteredRuns = 0;
    let stickyMatched = 0;
    let stickyRotated = 0;
    let stickyUnknown = 0;
    let stickyRuns = 0;

    for (const run of loadedRuns) {
      const t = run.totals;
      totalPlaces += t.total_places || 0;
      totalQueries += t.total_queries || 0;
      successfulQueries += t.successful_queries || 0;
      totalRequests += t.total_requests || 0;
      okRequests += t.ok_requests || 0;
      consentRequests += t.consent_requests || 0;
      hardBlocks += (t.block_403 || 0) + (t.block_429 || 0);
      totalElapsedS += run.elapsed_s || 0;

      if (typeof t.traffic_mb_wire === 'number' && t.traffic_mb_wire > 0) {
        totalWireMb += t.traffic_mb_wire;
        wireReportedRuns += 1;
      }

      if (typeof run.account_usage_delta_bytes === 'number') {
        totalAccountBytes += run.account_usage_delta_bytes;
        accountMeteredRuns += 1;
      }

      if (run.by_country) {
        for (const c of Object.values(run.by_country)) {
          softBlocks += c.soft_block || 0;
        }
      }

      if (run.sticky_continuity) {
        stickyMatched += run.sticky_continuity.query_ip_matched || 0;
        stickyRotated += run.sticky_continuity.query_ip_rotated || 0;
        stickyUnknown += run.sticky_continuity.query_ip_unknown || 0;
        stickyRuns += 1;
      }
    }

    const querySuccessPct = totalQueries > 0 ? (successfulQueries / totalQueries) * 100 : 0;
    const okRequestPct = totalRequests > 0 ? (okRequests / totalRequests) * 100 : 0;
    const totalAccountMb = accountMeteredRuns > 0 ? totalAccountBytes / (1024 * 1024) : null;

    const stickyTotal = stickyMatched + stickyRotated + stickyUnknown;
    const stickyMatchedPct = stickyTotal > 0 ? (stickyMatched / stickyTotal) * 100 : 0;
    const stickyRotatedPct = stickyTotal > 0 ? (stickyRotated / stickyTotal) * 100 : 0;
    const stickyUnknownPct = stickyTotal > 0 ? (stickyUnknown / stickyTotal) * 100 : 0;

    return {
      loadedCount: loadedRuns.length,
      totalCount: manifest.runs.length,
      totalPlaces,
      totalQueries,
      successfulQueries,
      querySuccessPct,
      totalRequests,
      okRequests,
      okRequestPct,
      consentRequests,
      hardBlocks,
      softBlocks,
      totalElapsedS,
      totalWireMb,
      wireReportedRuns,
      totalAccountMb,
      accountMeteredRuns,
      stickyMatched,
      stickyRotated,
      stickyUnknown,
      stickyTotal,
      stickyRuns,
      stickyMatchedPct,
      stickyRotatedPct,
      stickyUnknownPct,
    };
  }, [manifest, runsById]);

  // Core metrics derived directly from active run data
  const stats = useMemo(() => {
    if (!runData || !runData.totals) return null;
    const totals = runData.totals;
    const reqTotal = totals.total_requests || 1;
    const queryTotal = totals.total_queries || 1;

    const okPct = (totals.ok_requests / reqTotal) * 100;
    const consentPct = (totals.consent_requests / reqTotal) * 100;
    const hardBlocks = (totals.block_403 || 0) + (totals.block_429 || 0);
    const querySuccessPct = (totals.successful_queries / queryTotal) * 100;

    const wireMb = totals.traffic_mb_wire || 0;
    const accountBytes = runData.account_usage_delta_bytes;
    const accountMb = typeof accountBytes === 'number' ? accountBytes / (1024 * 1024) : null;
    const overheadPct = accountMb && wireMb > 0 ? ((accountMb - wireMb) / wireMb) * 100 : null;

    const sc = runData.sticky_continuity;
    const stickyTotal = sc ? sc.query_ip_matched + sc.query_ip_rotated + sc.query_ip_unknown : 0;
    const matchedPct = stickyTotal > 0 && sc ? (sc.query_ip_matched / stickyTotal) * 100 : 0;
    const rotatedPct = stickyTotal > 0 && sc ? (sc.query_ip_rotated / stickyTotal) * 100 : 0;
    const unknownPct = stickyTotal > 0 && sc ? (sc.query_ip_unknown / stickyTotal) * 100 : 0;

    return {
      totals,
      reqTotal,
      queryTotal,
      okPct,
      consentPct,
      hardBlocks,
      querySuccessPct,
      wireMb,
      accountMb,
      overheadPct,
      sc,
      stickyTotal,
      matchedPct,
      rotatedPct,
      unknownPct,
    };
  }, [runData]);

  // Country comparisons
  const countryList = useMemo(() => {
    if (!runData || !runData.by_country) return [];
    return Object.entries(runData.by_country).map(([code, data]) => {
      const q = data.queries || 1;
      const successRate = (data.successful_queries / q) * 100;
      const softBlocks = data.soft_block || 0;
      return {
        code,
        name: getCountryName(code),
        raw: data,
        successRate,
        softBlocks,
      };
    });
  }, [runData]);

  // Shared scale for country bars (based on maximum places extracted)
  const maxCountryPlaces = useMemo(() => {
    if (countryList.length === 0) return 2000;
    const maxPlaces = Math.max(...countryList.map((c) => c.raw.places));
    return Math.max(maxPlaces, 2000);
  }, [countryList]);

  // Variance data (same-IP vs new-IP rank overlap)
  const variance = useMemo(() => {
    if (!runData || !runData.variance) return null;
    const pairObj = runData.variance.by_pair_type || runData.variance;
    if (!pairObj || typeof pairObj !== 'object') return null;

    const sameIp = pairObj.same_ip as PairVarianceItem | undefined;
    const newIp = pairObj.new_ip as PairVarianceItem | undefined;

    if (!sameIp && !newIp) return null;

    return {
      sameIp,
      newIp,
    };
  }, [runData]);

  const hasSidebarContent = Boolean(manifest?.runs && manifest.runs.length > 0);

  return (
    <div className="min-h-screen bg-[#101114] text-[#eeeff2]">
      <div className="mx-auto max-w-[1520px] px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8 sm:space-y-10">
        {/* Compact Masthead */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#262930]">
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold tracking-tight text-[#eeeff2]">
              AnyIP Maps Benchmark
            </span>
          </div>

          <nav className="flex min-w-0 max-w-full flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#8a8f9c]">
            <a
              href="https://github.com/devsanthoshmk/anyip-maps-benchmark/blob/main/docs/first-report/README.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#eeeff2] transition-colors"
            >
              Report
            </a>

            <a
              href="https://github.com/devsanthoshmk/anyip-maps-benchmark"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#eeeff2] transition-colors"
            >
              Source
            </a>

            <button
              onClick={loadManifestAndRuns}
              disabled={loadingManifest || loadingOverall}
              className="hover:text-[#eeeff2] transition-colors disabled:opacity-40"
            >
              {loadingManifest || loadingOverall ? 'Refreshing…' : 'Refresh'}
            </button>
          </nav>
        </header>

        {/* Error message */}
        {error && (
          <div className="mx-auto max-w-3xl rounded border border-rose-900/60 bg-rose-950/20 px-4 py-3 text-xs text-rose-300">
            <div className="font-medium text-rose-200">Unable to load benchmark data</div>
            <p className="mt-0.5 text-rose-300/80">{error}</p>
          </div>
        )}

        {/* Responsive layout:
            - Wide desktop (xl+): Left sticky Benchmarks | Center Selected Run | Right sticky Overall Summary
            - Narrower screens (<xl): Single centered column — Top Overall Summary | Middle Selected Run | Bottom Benchmarks */}
        <div
          className={
            hasSidebarContent
              ? 'grid grid-cols-1 xl:grid-cols-[276px_minmax(0,1fr)_276px] 2xl:grid-cols-[292px_minmax(0,768px)_292px] xl:justify-center gap-10 xl:gap-8 2xl:gap-10 items-start'
              : 'mx-auto max-w-3xl'
          }
        >
          {/* Left Section (xl+) / Bottom (<xl): Benchmark References */}
          {hasSidebarContent && manifest?.runs && (
            <aside
              aria-label="Benchmark references"
              className="order-3 xl:order-1 xl:sticky xl:top-8 xl:self-start min-w-0 w-full max-w-3xl mx-auto xl:max-w-none"
            >
              <section className="pt-6 border-t border-[#262930] xl:rounded-md xl:border xl:border-[#262930] xl:bg-[#131418]/60 xl:p-4 space-y-3.5">
                <div className="flex items-baseline justify-between gap-2 xl:pb-2.5 xl:border-b xl:border-[#22242a]">
                  <div>
                    <h2 className="text-sm font-semibold text-[#eeeff2] tracking-tight">
                      Benchmarks
                    </h2>
                    <p className="text-[11px] text-[#8a8f9c] mt-0.5">
                      Published telemetry runs
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#5a5e6b] shrink-0">
                    {manifest.runs.length} {manifest.runs.length === 1 ? 'run' : 'runs'}
                  </span>
                </div>

                <div className="space-y-4 xl:max-h-[calc(100vh-10.5rem)] xl:overflow-y-auto xl:pr-0.5">
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-[11px] font-medium text-[#8a8f9c]">
                        Full telemetry
                      </h3>
                      <span className="text-[11px] font-mono tabular-nums text-[#5a5e6b]">
                        {groupedRuns.fullTelemetry.length}
                      </span>
                    </div>
                    {groupedRuns.fullTelemetry.length > 0 ? (
                      <div className="space-y-2">
                        {groupedRuns.fullTelemetry.map(({ item: r, benchNum }) => (
                          <BenchmarkRunCard
                            key={r.id}
                            run={r}
                            benchNum={benchNum}
                            isActive={r.id === selectedRunId}
                            onSelect={handleSelectRun}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#5a5e6b]">
                        {loadingOverall ? 'Loading runs…' : 'No full-telemetry runs'}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 pt-1 border-t border-[#22242a] xl:border-t-[#22242a]">
                    <div className="flex items-baseline justify-between gap-2 pt-2">
                      <h3 className="text-[11px] font-medium text-[#8a8f9c]">
                        Scraper-only
                      </h3>
                      <span className="text-[11px] font-mono tabular-nums text-[#5a5e6b]">
                        {groupedRuns.scraperOnly.length}
                      </span>
                    </div>
                    {groupedRuns.scraperOnly.length > 0 ? (
                      <div className="space-y-2">
                        {groupedRuns.scraperOnly.map(({ item: r, benchNum }) => (
                          <BenchmarkRunCard
                            key={r.id}
                            run={r}
                            benchNum={benchNum}
                            isActive={r.id === selectedRunId}
                            onSelect={handleSelectRun}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#5a5e6b]">
                        {loadingOverall ? 'Loading runs…' : 'No scraper-only runs'}
                      </p>
                    )}
                  </div>
                </div>
              </section>
            </aside>
          )}

          {/* Center Section (xl+) / Middle (<xl): Active Telemetry */}
          <main
            className={`${
              hasSidebarContent ? 'order-2 xl:order-2' : ''
            } min-w-0 w-full max-w-3xl mx-auto space-y-12 sm:space-y-14`}
          >
            {/* Loading placeholder */}
            {(loadingManifest || loadingRun) && !runData && (
              <div className="space-y-4 py-8 text-xs text-[#8a8f9c]">
                <div className="h-10 w-32 rounded bg-[#17181c] animate-pulse" />
                <div className="h-6 w-72 rounded bg-[#17181c] animate-pulse" />
                <div className="h-4 w-48 rounded bg-[#17181c] animate-pulse" />
              </div>
            )}

            {/* Active Telemetry View */}
            {runData && stats && (
              <>
                {/* Decisive Editorial Headline & Numbers */}
                <section className="space-y-4">
                  {activeRunItem && (
                    <div className="flex flex-wrap items-center gap-2.5 text-sm sm:text-base text-[#eeeff2]">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs sm:text-sm font-mono font-medium shrink-0 bg-[#1c1e24]">
                        <span className="text-[#3b82f6]">[{activeRunItem.number ?? '?'}]</span>
                        {manifest?.runs?.length ? (
                          <span className="text-[#8a8f9c]">/{manifest.runs.length}</span>
                        ) : null}
                      </span>
                      <span className="font-medium text-[#eeeff2] leading-snug">
                        {activeRunItem.title || activeRunItem.id}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <div className="text-5xl sm:text-6xl font-medium tracking-tight text-[#eeeff2] tabular-nums font-mono">
                      {stats.totals.total_places.toLocaleString()}
                    </div>
                    <h1 className="text-lg sm:text-xl font-normal text-[#eeeff2] tracking-tight">
                      place records extracted across {stats.totals.successful_queries} completed searches
                    </h1>
                  </div>

                  {/* Three small inline numbers */}
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#8a8f9c] pt-2">
                    <div>
                      <span className="font-medium text-[#eeeff2] tabular-nums font-mono">
                        {stats.totals.successful_queries} / {stats.totals.total_queries}
                      </span>{' '}
                      <span>successful searches ({formatPercent(stats.querySuccessPct, 0)})</span>
                    </div>

                    <span className="text-[#3a3d48] select-none" aria-hidden="true">•</span>

                    <div>
                      <span className="font-medium text-[#eeeff2] tabular-nums font-mono">
                        {formatDuration(runData.elapsed_s)}
                      </span>{' '}
                      <span>duration</span>
                    </div>

                    <span className="text-[#3a3d48] select-none" aria-hidden="true">•</span>

                    <div>
                      <span className="font-medium text-[#eeeff2] tabular-nums font-mono">
                        {stats.totals.total_requests}
                      </span>{' '}
                      <span>HTTP attempts</span>
                    </div>
                  </div>
                </section>

                {/* Run Notes Callout */}
                {runData.notes && (
                  <div className="rounded-md border border-[#262930] border-l-2 border-l-[#3b82f6]/70 bg-[#131418]/80 px-4 py-3 text-xs text-[#b8bcc8]">
                    <div className="flex items-start gap-2.5 leading-relaxed">
                      <Info className="h-3.5 w-3.5 text-[#3b82f6] shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{runData.notes}</span>
                    </div>
                  </div>
                )}

                {/* Country Comparison */}
                <section className="space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#eeeff2] tracking-tight">
                      Country comparison
                    </h2>
                    <p className="text-xs text-[#8a8f9c] mt-0.5">
                      Extracted place records on a common scale ({maxCountryPlaces.toLocaleString()} max).
                    </p>
                  </div>

                  <div className="space-y-5 pt-1">
                    {countryList.map((c) => {
                      const placePct = Math.min(100, (c.raw.places / maxCountryPlaces) * 100);
                      return (
                        <div key={c.code} className="space-y-1.5">
                          <div className="flex items-baseline justify-between text-xs">
                            <span className="font-medium text-[#eeeff2]">
                              {c.name}{' '}
                              <span className="font-mono text-[#5a5e6b] font-normal">
                                ({c.code})
                              </span>
                            </span>
                            <span className="font-mono tabular-nums text-[#eeeff2] font-medium">
                              {c.raw.places.toLocaleString()} places
                            </span>
                          </div>

                          {/* Horizontal bar on common scale */}
                          <div
                            className="h-2 w-full bg-[#18191e] rounded-sm overflow-hidden"
                            role="progressbar"
                            aria-valuenow={c.raw.places}
                            aria-valuemin={0}
                            aria-valuemax={maxCountryPlaces}
                            aria-label={`${c.name} extracted places`}
                          >
                            <div
                              className="h-full bg-[#3b82f6] rounded-sm transition-all duration-300"
                              style={{ width: `${placePct}%` }}
                            />
                          </div>

                          {/* Under-bar metadata */}
                          <div className="flex flex-wrap items-center justify-between gap-y-1 text-xs text-[#8a8f9c]">
                            <span className="font-mono tabular-nums">
                              {c.raw.successful_queries} of {c.raw.queries} searches ({formatPercent(c.successRate, 0)})
                            </span>
                            <div className="flex items-center gap-3 font-mono tabular-nums">
                              <span>{Math.round(c.raw.avg_latency_ms).toLocaleString()} ms latency</span>
                              {c.softBlocks > 0 && (
                                <span className="text-amber-400">
                                  {c.softBlocks} soft {c.softBlocks === 1 ? 'block' : 'blocks'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* IP Continuity Strip */}
                <section className="space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#eeeff2] tracking-tight">
                      Session IP continuity
                    </h2>
                    <p className="text-xs text-[#8a8f9c] mt-0.5">
                      Proportion of queries retaining the designated residential egress IP during sticky sessions.
                    </p>
                  </div>

                  {stats.sc ? (
                    <div className="space-y-3 pt-1">
                      {/* Single segmented continuity strip */}
                      <div
                        className="h-2.5 w-full bg-[#18191e] rounded-sm overflow-hidden flex"
                        aria-label="IP continuity proportion bar"
                      >
                        <div
                          style={{ width: `${stats.matchedPct}%` }}
                          className="bg-[#3b82f6] h-full transition-all duration-300"
                          title={`Matched: ${stats.sc.query_ip_matched}`}
                        />
                        <div
                          style={{ width: `${stats.rotatedPct}%` }}
                          className="bg-amber-500 h-full transition-all duration-300"
                          title={`Rotated: ${stats.sc.query_ip_rotated}`}
                        />
                        <div
                          style={{ width: `${stats.unknownPct}%` }}
                          className="bg-[#3a3d48] h-full transition-all duration-300"
                          title={`Untracked: ${stats.sc.query_ip_unknown}`}
                        />
                      </div>

                      {/* Counts below strip */}
                      <div className="flex flex-wrap items-center gap-6 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-[#3b82f6]" aria-hidden="true" />
                          <span className="text-[#eeeff2] font-mono tabular-nums">
                            {stats.sc.query_ip_matched} matched
                          </span>
                          <span className="text-[#8a8f9c]">({formatPercent(stats.matchedPct, 0)})</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                          <span className="text-[#eeeff2] font-mono tabular-nums">
                            {stats.sc.query_ip_rotated} rotated
                          </span>
                          <span className="text-[#8a8f9c]">({formatPercent(stats.rotatedPct, 0)})</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-[#3a3d48]" aria-hidden="true" />
                          <span className="text-[#eeeff2] font-mono tabular-nums">
                            {stats.sc.query_ip_unknown} untracked
                          </span>
                          <span className="text-[#8a8f9c]">({formatPercent(stats.unknownPct, 0)})</span>
                        </div>
                      </div>

                      <p className="text-xs text-[#8a8f9c] leading-relaxed pt-1">
                        The counts compare the exit IP seen by an independent service before and after each search. A match does not rule out a change between checks.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded border border-[#262930] bg-[#131418]/60 px-4 py-3">
                      <p className="text-xs text-[#5a5e6b] italic">
                        IP witness checks were not collected in this run. This test used the production scraper directly without the gmap-bench experiment harness that records exit IP before and after each query.
                      </p>
                    </div>
                  )}
                </section>

                {/* Paired Rank Overlap Plots */}
                <section className="space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#eeeff2] tracking-tight">
                      Search result rank overlap
                    </h2>
                    <p className="text-xs text-[#8a8f9c] mt-0.5">
                      Overlap metrics between identical search pairs executed on the same residential IP versus across rotated IPs.
                    </p>
                  </div>

                  {variance ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-2">
                        {/* Same IP column */}
                        {variance.sameIp && (
                          <div className="space-y-3.5">
                            <div className="flex items-baseline justify-between text-xs pb-1 border-b border-[#262930]">
                              <span className="font-medium text-[#eeeff2]">Same IP</span>
                              <span className="font-mono text-[#8a8f9c]">
                                n = {variance.sameIp.n_pairs} pairs
                              </span>
                            </div>

                            <div className="space-y-2.5">
                              <OverlapMetricRow
                                label="Jaccard @ 20"
                                value={variance.sameIp.jaccard_20_mean}
                              />
                              <OverlapMetricRow
                                label="Jaccard @ 40"
                                value={variance.sameIp.jaccard_40_mean}
                              />
                              <OverlapMetricRow
                                label="RBO (p=0.90)"
                                value={variance.sameIp.rbo_mean}
                              />
                              <OverlapMetricRow
                                label="Kendall tau"
                                value={variance.sameIp.kendall_tau_mean}
                              />
                            </div>
                          </div>
                        )}

                        {/* New IP column */}
                        {variance.newIp && (
                          <div className="space-y-3.5">
                            <div className="flex items-baseline justify-between text-xs pb-1 border-b border-[#262930]">
                              <span className="font-medium text-[#eeeff2]">New IP</span>
                              <span className="font-mono text-[#8a8f9c]">
                                n = {variance.newIp.n_pairs} pairs
                              </span>
                            </div>

                            <div className="space-y-2.5">
                              <OverlapMetricRow
                                label="Jaccard @ 20"
                                value={variance.newIp.jaccard_20_mean}
                              />
                              <OverlapMetricRow
                                label="Jaccard @ 40"
                                value={variance.newIp.jaccard_40_mean}
                              />
                              <OverlapMetricRow
                                label="RBO (p=0.90)"
                                value={variance.newIp.rbo_mean}
                              />
                              <OverlapMetricRow
                                label="Kendall tau"
                                value={variance.newIp.kendall_tau_mean}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <p className="text-xs text-[#8a8f9c] leading-relaxed pt-2">
                        Sample sizes: {variance.sameIp?.n_pairs ?? 0} same-IP pairs, {variance.newIp?.n_pairs ?? 0} new-IP pairs. These metrics compare result overlap for identical query pairs in this run. They describe observed overlap and do not imply that IP rotation caused the differences.
                      </p>
                    </>
                  ) : (
                    <div className="rounded border border-[#262930] bg-[#131418]/60 px-4 py-3">
                      <p className="text-xs text-[#5a5e6b] italic">
                        Variance analysis was not collected in this run. This test ran each query once without same-IP / new-IP repeat pairs, so rank overlap metrics are unavailable.
                      </p>
                    </div>
                  )}
                </section>

                {/* Methods, Limits, and Raw Evidence */}
                <section className="pt-6 border-t border-[#262930] space-y-4">
                  <details className="group">
                    <summary className="flex items-center justify-between text-xs font-medium text-[#8a8f9c] hover:text-[#eeeff2] cursor-pointer select-none py-1">
                      <span>Methodology and limitations</span>
                      <span className="text-[10px] text-[#5a5e6b] group-open:rotate-180 transition-transform">
                        ▾
                      </span>
                    </summary>

                    <div className="mt-3 space-y-3 text-xs text-[#8a8f9c] leading-relaxed pl-1">
                      <div>
                        <span className="text-[#eeeff2] font-medium">Soft blocks and consent dialogs.</span>
                        <p className="mt-0.5">
                          Google Maps returns cookie consent walls or empty results with HTTP 200 rather than HTTP 403 Forbidden. Scrapers must inspect parsed place arrays rather than HTTP response codes alone.
                        </p>
                      </div>

                      <div>
                        <span className="text-[#eeeff2] font-medium">Bandwidth and metering.</span>
                        <p className="mt-0.5">
                          The client estimated {formatNumber(stats.wireMb, 2)} MiB of HTTP traffic. The account meter {stats.accountMb !== null ? `increased by ${stats.accountMb.toFixed(2)} MiB` : 'was not recorded'}. The benchmark does not isolate the difference.
                        </p>
                      </div>

                      <div>
                        <span className="text-[#eeeff2] font-medium">Residential peer lifetime.</span>
                        <p className="mt-0.5">
                          Residential IPs run on consumer hardware with dynamic DHCP leases. Sticky sessions preserve the peer when reachable, but involuntary node turnover occurs when an endpoint disconnects.
                        </p>
                      </div>
                    </div>
                  </details>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[#5a5e6b]">
                    <span>Evidence data</span>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 [overflow-wrap:anywhere]">
                      <a
                        href={MANIFEST_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#8a8f9c] hover:text-[#eeeff2] underline underline-offset-2 transition-colors"
                      >
                        index.json
                      </a>
                      {activeRunItem && (
                        <a
                          href={resolveRelativeUrl(MANIFEST_URL, activeRunItem.path)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#8a8f9c] hover:text-[#eeeff2] underline underline-offset-2 transition-colors"
                        >
                          {activeRunItem.id}.json
                        </a>
                      )}
                      <a
                        href="https://github.com/devsanthoshmk/anyip-maps-benchmark"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#8a8f9c] hover:text-[#eeeff2] underline underline-offset-2 transition-colors"
                      >
                        source repository
                      </a>
                    </div>
                  </div>
                </section>
              </>
            )}
          </main>

          {/* Right Section (xl+) / Top (<xl): Overall Summary */}
          {hasSidebarContent && (
            <aside
              aria-label="Overall summary"
              className="order-1 xl:order-3 xl:sticky xl:top-8 xl:self-start min-w-0 w-full max-w-3xl mx-auto xl:max-w-none"
            >
              {/* Single-column (<xl): Open editorial pattern matching the active session view */}
              <section className="xl:hidden pb-10 border-b border-[#262930] space-y-6">
                <div className="flex items-center justify-between gap-2 text-xs text-[#8a8f9c]">
                  <span className="font-semibold text-[#eeeff2] tracking-tight">
                    Overall summary
                  </span>
                  <span className="font-mono text-[11px] text-[#5a5e6b]">
                    {overallStats
                      ? overallStats.loadedCount < overallStats.totalCount
                        ? `${overallStats.loadedCount} / ${overallStats.totalCount} runs`
                        : `${overallStats.loadedCount} published ${overallStats.loadedCount === 1 ? 'run' : 'runs'}`
                      : 'Loading runs…'}
                  </span>
                </div>

                {!overallStats ? (
                  <div className="space-y-3 py-2">
                    <div className="h-10 w-36 rounded bg-[#17181c] animate-pulse" />
                    <div className="h-5 w-64 rounded bg-[#17181c] animate-pulse" />
                    <div className="h-4 w-48 rounded bg-[#17181c] animate-pulse" />
                  </div>
                ) : (
                  <>
                    <div className="space-y-4">
                      <div className="flex flex-col gap-1.5">
                        <div className="text-5xl font-medium tracking-tight text-[#eeeff2] tabular-nums font-mono">
                          {overallStats.totalPlaces.toLocaleString()}
                        </div>
                        <p className="text-lg font-normal text-[#eeeff2] tracking-tight">
                          place records extracted across {overallStats.successfulQueries.toLocaleString()} completed searches overall
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#8a8f9c] pt-1">
                        <div>
                          <span className="font-medium text-[#eeeff2] tabular-nums font-mono">
                            {overallStats.successfulQueries.toLocaleString()} / {overallStats.totalQueries.toLocaleString()}
                          </span>{' '}
                          <span>successful searches ({formatPercent(overallStats.querySuccessPct, 0)})</span>
                        </div>

                        <span className="text-[#3a3d48] select-none" aria-hidden="true">•</span>

                        <div>
                          <span className="font-medium text-[#eeeff2] tabular-nums font-mono">
                            {formatDuration(overallStats.totalElapsedS)}
                          </span>{' '}
                          <span>duration</span>
                        </div>

                        <span className="text-[#3a3d48] select-none" aria-hidden="true">•</span>

                        <div>
                          <span className="font-medium text-[#eeeff2] tabular-nums font-mono">
                            {overallStats.totalRequests.toLocaleString()}
                          </span>{' '}
                          <span>HTTP attempts ({formatPercent(overallStats.okRequestPct, 1)} OK)</span>
                        </div>

                        <span className="text-[#3a3d48] select-none" aria-hidden="true">•</span>

                        <div>
                          <span className="font-medium text-[#eeeff2] tabular-nums font-mono">
                            {overallStats.totalAccountMb !== null
                              ? formatDataVolume(overallStats.totalAccountMb)
                              : overallStats.wireReportedRuns > 0
                                ? formatDataVolume(overallStats.totalWireMb)
                                : '—'}
                          </span>{' '}
                          <span>
                            AnyIP usage
                            {overallStats.accountMeteredRuns > 0 && overallStats.wireReportedRuns > 0
                              ? ` (${formatDataVolume(overallStats.totalWireMb)} wire)`
                              : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs text-[#8a8f9c]">
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                        <span>
                          <span className="font-mono tabular-nums text-[#eeeff2]">
                            {overallStats.okRequests.toLocaleString()}
                          </span>{' '}
                          OK requests
                        </span>
                        <span>
                          <span className="font-mono tabular-nums text-[#eeeff2]">
                            {overallStats.hardBlocks.toLocaleString()}
                          </span>{' '}
                          hard blocks
                        </span>
                        <span>
                          <span className="font-mono tabular-nums text-[#eeeff2]">
                            {overallStats.consentRequests.toLocaleString()}
                          </span>{' '}
                          consent
                        </span>
                        <span>
                          <span className="font-mono tabular-nums text-[#eeeff2]">
                            {overallStats.softBlocks.toLocaleString()}
                          </span>{' '}
                          soft blocks
                        </span>
                      </div>
                    </div>

                    {overallStats.stickyTotal > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="text-[#8a8f9c]">
                            Overall session IP continuity ({overallStats.stickyRuns}{' '}
                            {overallStats.stickyRuns === 1 ? 'run' : 'runs'})
                          </span>
                          <span className="font-mono tabular-nums text-[#eeeff2] font-medium">
                            {formatPercent(overallStats.stickyMatchedPct, 1)}
                          </span>
                        </div>

                        <div
                          className="h-2 w-full bg-[#18191e] rounded-sm overflow-hidden flex"
                          aria-label="Overall IP continuity proportion bar"
                        >
                          <div
                            style={{ width: `${overallStats.stickyMatchedPct}%` }}
                            className="bg-[#3b82f6] h-full transition-all duration-300"
                          />
                          <div
                            style={{ width: `${overallStats.stickyRotatedPct}%` }}
                            className="bg-amber-500 h-full transition-all duration-300"
                          />
                          <div
                            style={{ width: `${overallStats.stickyUnknownPct}%` }}
                            className="bg-[#3a3d48] h-full transition-all duration-300"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-5 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-[#3b82f6]" aria-hidden="true" />
                            <span className="text-[#eeeff2] font-mono tabular-nums">
                              {overallStats.stickyMatched.toLocaleString()} matched
                            </span>
                            <span className="text-[#8a8f9c]">
                              ({formatPercent(overallStats.stickyMatchedPct, 0)})
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                            <span className="text-[#eeeff2] font-mono tabular-nums">
                              {overallStats.stickyRotated.toLocaleString()} rotated
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-[#3a3d48]" aria-hidden="true" />
                            <span className="text-[#eeeff2] font-mono tabular-nums">
                              {overallStats.stickyUnknown.toLocaleString()} untracked
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* Desktop (xl+): Compact sticky sidebar */}
              <section className="hidden xl:block rounded-md border border-[#262930] bg-[#131418]/75 p-4 space-y-4">
                <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#22242a]">
                  <div>
                    <h2 className="text-sm font-semibold text-[#eeeff2] tracking-tight">
                      Overall summary
                    </h2>
                    <p className="text-[11px] text-[#8a8f9c] mt-0.5">
                      {overallStats
                        ? overallStats.loadedCount < overallStats.totalCount
                          ? `Aggregating ${overallStats.loadedCount} of ${overallStats.totalCount} runs`
                          : `Across ${overallStats.loadedCount} published ${overallStats.loadedCount === 1 ? 'run' : 'runs'}`
                        : 'Aggregating published runs'}
                    </p>
                  </div>
                  {loadingOverall && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[#3b82f6] animate-pulse shrink-0"
                      title="Loading benchmark datasets"
                    />
                  )}
                </div>

                {!overallStats ? (
                  <div className="space-y-3 py-2">
                    <div className="h-8 w-28 rounded bg-[#17181c] animate-pulse" />
                    <div className="h-3 w-40 rounded bg-[#17181c] animate-pulse" />
                    <div className="h-3 w-full rounded bg-[#17181c] animate-pulse" />
                    <div className="h-3 w-4/5 rounded bg-[#17181c] animate-pulse" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Overall Places Extracted */}
                    <div>
                      <div className="text-3xl font-medium tracking-tight text-[#eeeff2] tabular-nums font-mono">
                        {overallStats.totalPlaces.toLocaleString()}
                      </div>
                      <p className="text-xs text-[#8a8f9c] mt-0.5">
                        total place records extracted
                      </p>
                    </div>

                    {/* Overall Searches */}
                    <div className="pt-3 border-t border-[#22242a] space-y-1.5">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-[#8a8f9c]">Successful searches</span>
                        <span className="font-mono tabular-nums text-[#eeeff2] font-medium">
                          {formatPercent(overallStats.querySuccessPct, 0)}
                        </span>
                      </div>
                      <div
                        className="h-1.5 w-full bg-[#18191e] rounded-sm overflow-hidden"
                        role="progressbar"
                        aria-valuenow={overallStats.querySuccessPct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Overall successful searches"
                      >
                        <div
                          className="h-full bg-[#3b82f6] rounded-sm transition-all duration-300"
                          style={{ width: `${Math.min(100, overallStats.querySuccessPct)}%` }}
                        />
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#5a5e6b]">
                        {overallStats.successfulQueries.toLocaleString()} / {overallStats.totalQueries.toLocaleString()} queries
                      </div>
                    </div>

                    {/* Overall HTTP Attempts & Requests Processed */}
                    <div className="pt-3 border-t border-[#22242a] space-y-1.5">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-[#8a8f9c]">HTTP attempts overall</span>
                        <span className="font-mono tabular-nums text-[#eeeff2] font-medium">
                          {overallStats.totalRequests.toLocaleString()}
                        </span>
                      </div>
                      <div
                        className="h-1.5 w-full bg-[#18191e] rounded-sm overflow-hidden"
                        role="progressbar"
                        aria-valuenow={overallStats.okRequestPct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Overall HTTP request success rate"
                      >
                        <div
                          className="h-full bg-[#3b82f6] rounded-sm transition-all duration-300"
                          style={{ width: `${Math.min(100, overallStats.okRequestPct)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#5a5e6b]">
                        <span>{overallStats.okRequests.toLocaleString()} OK processed</span>
                        <span>{formatPercent(overallStats.okRequestPct, 1)}</span>
                      </div>
                    </div>

                    {/* AnyIP Usage Consumed */}
                    <div className="pt-3 border-t border-[#22242a] space-y-1">
                      <div className="flex items-baseline justify-between text-xs gap-2">
                        <span className="text-[#8a8f9c]">AnyIP usage consumed</span>
                        <span className="font-mono tabular-nums text-[#eeeff2] font-medium shrink-0">
                          {overallStats.totalAccountMb !== null
                            ? formatDataVolume(overallStats.totalAccountMb)
                            : overallStats.wireReportedRuns > 0
                              ? formatDataVolume(overallStats.totalWireMb)
                              : '—'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#5a5e6b] leading-relaxed">
                        {overallStats.accountMeteredRuns > 0 ? (
                          <>
                            Account meter ({overallStats.accountMeteredRuns}{' '}
                            {overallStats.accountMeteredRuns === 1 ? 'run' : 'runs'})
                            {overallStats.wireReportedRuns > 0 && (
                              <> · {formatDataVolume(overallStats.totalWireMb)} wire</>
                            )}
                          </>
                        ) : overallStats.wireReportedRuns > 0 ? (
                          <>
                            Wire HTTP ({overallStats.wireReportedRuns}{' '}
                            {overallStats.wireReportedRuns === 1 ? 'run' : 'runs'})
                          </>
                        ) : (
                          'Traffic metering not recorded'
                        )}
                      </div>
                    </div>

                    {/* Total Duration & Blocks */}
                    <div className="pt-3 border-t border-[#22242a] space-y-2 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[#8a8f9c]">Cumulative duration</span>
                        <span className="font-mono tabular-nums text-[#eeeff2]">
                          {formatDuration(overallStats.totalElapsedS)}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[#8a8f9c]">Hard blocks (403/429)</span>
                        <span className="font-mono tabular-nums text-[#eeeff2]">
                          {overallStats.hardBlocks.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[#8a8f9c]">Consent / soft blocks</span>
                        <span className="font-mono tabular-nums text-[#eeeff2]">
                          {overallStats.consentRequests.toLocaleString()} / {overallStats.softBlocks.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {/* Overall IP Continuity */}
                    {overallStats.stickyTotal > 0 && (
                      <div className="pt-3 border-t border-[#22242a] space-y-2">
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="text-[#8a8f9c]">Session IP continuity</span>
                          <span className="font-mono tabular-nums text-[#eeeff2] font-medium">
                            {formatPercent(overallStats.stickyMatchedPct, 1)}
                          </span>
                        </div>
                        <div
                          className="h-2 w-full bg-[#18191e] rounded-sm overflow-hidden flex"
                          aria-label="Overall IP continuity proportion bar"
                        >
                          <div
                            style={{ width: `${overallStats.stickyMatchedPct}%` }}
                            className="bg-[#3b82f6] h-full transition-all duration-300"
                            title={`Matched: ${overallStats.stickyMatched}`}
                          />
                          <div
                            style={{ width: `${overallStats.stickyRotatedPct}%` }}
                            className="bg-amber-500 h-full transition-all duration-300"
                            title={`Rotated: ${overallStats.stickyRotated}`}
                          />
                          <div
                            style={{ width: `${overallStats.stickyUnknownPct}%` }}
                            className="bg-[#3a3d48] h-full transition-all duration-300"
                            title={`Untracked: ${overallStats.stickyUnknown}`}
                          />
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#5a5e6b]">
                          {overallStats.stickyMatched.toLocaleString()} / {overallStats.stickyTotal.toLocaleString()} matched ({overallStats.stickyRuns}{' '}
                          {overallStats.stickyRuns === 1 ? 'run' : 'runs'})
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

function BenchmarkRunCard({
  run,
  benchNum,
  isActive,
  onSelect,
}: {
  run: RunIndexItem;
  benchNum: number;
  isActive: boolean;
  onSelect: (run: RunIndexItem) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(run)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(run);
        }
      }}
      className={`group cursor-pointer rounded border p-3 xl:p-2.5 transition-colors ${
        isActive
          ? 'bg-[#17181c] border-[#3b82f6]/50 ring-1 ring-[#3b82f6]/20'
          : 'bg-[#131418]/60 border-[#22242a] hover:border-[#3b82f6]/40 hover:bg-[#16181d]'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center xl:flex-col xl:items-stretch justify-between gap-2.5 xl:gap-1.5">
        <div className="flex items-start sm:items-center xl:items-start gap-2.5 xl:flex-col xl:gap-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2 w-full xl:w-full sm:w-auto">
            <a
              href={`?bench=${benchNum}`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onSelect(run);
              }}
              className="inline-flex items-center px-2 py-0.5 xl:px-1.5 rounded text-xs xl:text-[11px] font-mono font-medium shrink-0 bg-[#1c1e24] text-[#3b82f6] group-hover:bg-[#252830] transition-colors"
              title={`Load Benchmark ${benchNum}`}
            >
              [{benchNum}]
            </a>

            <a
              href={resolveRelativeUrl(MANIFEST_URL, run.path)}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="hidden xl:inline text-[#8a8f9c] hover:text-[#eeeff2] text-[10px] font-mono underline underline-offset-2 transition-colors shrink-0"
              title="View raw JSON dataset"
            >
              json ↗
            </a>
          </div>

          <div className="min-w-0 flex-1">
            <a
              href={`?bench=${benchNum}`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onSelect(run);
              }}
              className="block text-xs font-medium text-[#eeeff2] group-hover:text-[#3b82f6] transition-colors leading-snug"
            >
              {run.title || `Benchmark ${benchNum}`}
            </a>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="text-[11px] xl:text-[10px] font-mono text-[#5a5e6b] truncate">
                {run.id}
              </span>
              {!isActive ? (
                <span className="hidden xl:inline shrink-0 text-[10px] font-mono text-[#8a8f9c] group-hover:text-[#3b82f6] transition-colors">
                  Load →
                </span>
              ) : (
                <span className="hidden xl:inline shrink-0 text-[10px] font-mono text-[#5a5e6b]">
                  Loaded
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs shrink-0 xl:hidden">
          <a
            href={resolveRelativeUrl(MANIFEST_URL, run.path)}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-[#8a8f9c] hover:text-[#eeeff2] text-[11px] font-mono underline underline-offset-2 transition-colors"
            title="View raw JSON dataset"
          >
            raw json ↗
          </a>
          {!isActive ? (
            <span className="px-2.5 py-1 text-xs font-mono rounded bg-[#1c1e24] border border-[#272930] text-[#eeeff2] group-hover:border-[#3b82f6] group-hover:text-[#3b82f6] transition-colors">
              Load telemetry
            </span>
          ) : (
            <span className="text-[11px] font-mono text-[#8a8f9c] px-2 py-1">
              Loaded
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function OverlapMetricRow({
  label,
  value,
}: {
  label: string;
  value: number | undefined | null;
}) {
  const numericVal = typeof value === 'number' && !isNaN(value) ? value : 0;
  const pct = Math.min(100, Math.max(0, numericVal * 100));

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-[#8a8f9c]">{label}</span>
        <span className="font-mono tabular-nums text-[#eeeff2] font-medium">
          {typeof value === 'number' ? value.toFixed(3) : 'N/A'}
        </span>
      </div>

      <div
        className="h-1.5 w-full bg-[#18191e] rounded-sm overflow-hidden"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label} overlap`}
      >
        <div
          className="h-full bg-[#3b82f6] rounded-sm transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
