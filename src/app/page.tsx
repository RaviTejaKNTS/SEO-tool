"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";

import type {
  AuditCategory,
  DomainSummary,
  IssueAggregate,
  PageAudit,
  SiteAuditResult,
  SitemapCandidate,
} from "@/lib/seo/types";

type ScanApiResponse = {
  data?: DomainSummary;
  error?: string;
};

type AuditApiResponse = {
  data?: SiteAuditResult;
  error?: string;
};

interface EditableSitemap extends SitemapCandidate {
  id: string;
  selected: boolean;
}

type DrilldownState =
  | {
      mode: "issue";
      issue: IssueAggregate;
      pages: PageAudit[];
    }
  | {
      mode: "category";
      category: AuditCategory;
      pages: PageAudit[];
    }
  | null;

const CATEGORY_LABELS: Record<AuditCategory, string> = {
  "on-page": "On-Page SEO",
  links: "Links",
  usability: "Usability",
  performance: "Performance",
  social: "Social",
  other: "Other",
};

const CATEGORY_ORDER: AuditCategory[] = ["on-page", "links", "usability", "performance", "social", "other"];

function makeId(): string {
  return Math.random().toString(36).slice(2, 11);
}

function toPercent(value: number): string {
  return `${Math.max(0, Math.min(100, value))}%`;
}

function statusColor(status: number): string {
  if (status >= 500) {
    return "text-red-300";
  }

  if (status >= 400) {
    return "text-orange-300";
  }

  if (status >= 300) {
    return "text-amber-300";
  }

  if (status >= 200) {
    return "text-emerald-300";
  }

  return "text-zinc-400";
}

function gradeTone(grade: string): string {
  if (grade.startsWith("A")) {
    return "text-emerald-300";
  }

  if (grade.startsWith("B")) {
    return "text-blue-300";
  }

  if (grade.startsWith("C")) {
    return "text-amber-300";
  }

  if (grade.startsWith("D")) {
    return "text-orange-300";
  }

  return "text-red-300";
}

function priorityClass(priority: "high" | "medium" | "low"): string {
  if (priority === "high") {
    return "border-red-400/45 bg-red-500/15 text-red-200";
  }

  if (priority === "medium") {
    return "border-amber-400/45 bg-amber-500/15 text-amber-200";
  }

  return "border-blue-400/45 bg-blue-500/15 text-blue-200";
}

function issueSeverityClass(severity: IssueAggregate["severity"]): string {
  if (severity === "critical") {
    return "border-red-400/45 bg-red-500/15 text-red-200";
  }

  if (severity === "high") {
    return "border-orange-400/45 bg-orange-500/15 text-orange-200";
  }

  if (severity === "medium") {
    return "border-amber-400/45 bg-amber-500/15 text-amber-200";
  }

  return "border-blue-400/45 bg-blue-500/15 text-blue-200";
}

function scoreNarrative(score: number): string {
  if (score >= 90) {
    return "Your technical baseline is strong. Focus on incremental quality wins and consistency.";
  }

  if (score >= 75) {
    return "Good foundation. Fixing recurring issues can quickly lift crawl quality and ranking readiness.";
  }

  if (score >= 60) {
    return "Mixed quality. Prioritize high-impact fixes before scaling new content.";
  }

  if (score >= 45) {
    return "Several core signals are weak. Address indexing and on-page structure first.";
  }

  return "Critical issues are suppressing performance. Triage the highest-risk pages immediately.";
}

function formatGeneratedAt(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }

  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  });
}

function scoreBarClass(score: number): string {
  if (score >= 85) {
    return "bg-emerald-300";
  }

  if (score >= 65) {
    return "bg-amber-300";
  }

  return "bg-red-400";
}

function pageIssueCountByCategory(page: PageAudit, category: AuditCategory): number {
  return page.issues.filter((issue) => issue.category === category).length;
}

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export default function Home() {
  const [domainInput, setDomainInput] = useState("");
  const [scanLoading, setScanLoading] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [scanData, setScanData] = useState<DomainSummary | null>(null);
  const [auditData, setAuditData] = useState<SiteAuditResult | null>(null);
  const [sitemaps, setSitemaps] = useState<EditableSitemap[]>([]);
  const [scanError, setScanError] = useState("");
  const [auditError, setAuditError] = useState("");
  const [drilldown, setDrilldown] = useState<DrilldownState>(null);

  const orderedCategoryScores = useMemo(() => {
    if (!auditData) {
      return [];
    }

    const scoreMap = new Map(auditData.categoryScores.map((score) => [score.category, score]));
    return CATEGORY_ORDER.map((category) => scoreMap.get(category)).filter((score): score is NonNullable<typeof score> => Boolean(score));
  }, [auditData]);

  const issueToPagesMap = useMemo(() => {
    if (!auditData) {
      return new Map<string, PageAudit[]>();
    }

    const map = new Map<string, PageAudit[]>();

    for (const issue of auditData.issueBreakdown) {
      const matchingPages = auditData.pages
        .filter((page) => page.issues.some((pageIssue) => pageIssue.code === issue.code))
        .sort((a, b) => b.issues.length - a.issues.length);

      map.set(issue.code, matchingPages);
    }

    return map;
  }, [auditData]);

  const categoryToPagesMap = useMemo(() => {
    if (!auditData) {
      return new Map<AuditCategory, PageAudit[]>();
    }

    const map = new Map<AuditCategory, PageAudit[]>();

    for (const category of CATEGORY_ORDER) {
      const pages = auditData.pages
        .filter((page) => pageIssueCountByCategory(page, category) > 0)
        .sort(
          (a, b) => pageIssueCountByCategory(b, category) - pageIssueCountByCategory(a, category),
        );
      map.set(category, pages);
    }

    return map;
  }, [auditData]);

  const priorityRecommendations = useMemo(() => {
    if (!auditData) {
      return [];
    }

    return auditData.recommendations.slice(0, 5);
  }, [auditData]);

  const topIssues = useMemo(() => {
    if (!auditData) {
      return [];
    }

    return auditData.issueBreakdown.slice(0, 9);
  }, [auditData]);

  const topProblemPages = useMemo(() => {
    if (!auditData) {
      return [];
    }

    return auditData.topProblemPages.slice(0, 10);
  }, [auditData]);

  const pageRows = useMemo(() => {
    if (!auditData) {
      return [];
    }

    return [...auditData.pages]
      .sort((a, b) => b.issues.length - a.issues.length)
      .slice(0, 30);
  }, [auditData]);

  const crawlNarrative = useMemo(() => {
    if (!auditData) {
      return "";
    }

    const noTitleRatio = Math.round((auditData.contentSummary.pagesWithNoTitle / Math.max(1, auditData.summary.totalUrlsAudited)) * 100);
    const noMetaRatio = Math.round((auditData.contentSummary.pagesWithNoMetaDescription / Math.max(1, auditData.summary.totalUrlsAudited)) * 100);
    const thinRatio = Math.round((auditData.contentSummary.pagesWithThinContent / Math.max(1, auditData.summary.totalUrlsAudited)) * 100);

    return `${noTitleRatio}% of pages are missing optimized titles, ${noMetaRatio}% are missing meta descriptions, and ${thinRatio}% look thin on content depth.`;
  }, [auditData]);

  useEffect(() => {
    if (!drilldown) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setDrilldown(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drilldown]);

  async function handleDomainScan(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setScanLoading(true);
    setScanError("");
    setAuditData(null);
    setAuditError("");

    try {
      const response = await fetch("/api/scan-domain", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ domain: domainInput }),
      });

      const payload = (await response.json()) as ScanApiResponse;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error ?? "Could not scan domain.");
      }

      setScanData(payload.data);

      const editable: EditableSitemap[] = payload.data.sitemapCandidates.map((candidate) => ({
        ...candidate,
        id: makeId(),
        selected: candidate.reachable,
      }));

      if (editable.length === 0) {
        editable.push({
          id: makeId(),
          selected: true,
          source: "user-provided",
          reachable: false,
          url: `${payload.data.normalized}/sitemap.xml`,
        });
      }

      setSitemaps(editable);
    } catch (error) {
      setScanError(error instanceof Error ? error.message : "Unexpected error while scanning domain.");
      setScanData(null);
      setSitemaps([]);
    } finally {
      setScanLoading(false);
    }
  }

  function addSitemapRow(): void {
    setSitemaps((current) => [
      ...current,
      {
        id: makeId(),
        selected: true,
        source: "user-provided",
        reachable: true,
        url: "",
      },
    ]);
  }

  function updateSitemapRow(id: string, patch: Partial<EditableSitemap>): void {
    setSitemaps((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function removeSitemapRow(id: string): void {
    setSitemaps((current) => current.filter((item) => item.id !== id));
  }

  async function runAudit(): Promise<void> {
    if (!scanData) {
      return;
    }

    setAuditLoading(true);
    setAuditError("");

    try {
      const selectedSitemaps = sitemaps
        .filter((sitemap) => sitemap.selected)
        .map((sitemap) => sitemap.url.trim())
        .filter(Boolean);

      const response = await fetch("/api/run-audit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          domain: scanData.normalized,
          sitemaps: selectedSitemaps,
        }),
      });

      const payload = (await response.json()) as AuditApiResponse;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error ?? "Audit failed.");
      }

      setAuditData(payload.data);
    } catch (error) {
      setAuditError(error instanceof Error ? error.message : "Unexpected error while running audit.");
      setAuditData(null);
    } finally {
      setAuditLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#040404] text-zinc-100">
      <div className="grid-overlay pointer-events-none fixed inset-0 opacity-50" />
      <div className="mx-auto w-full max-w-[1440px] px-6 pb-28 pt-8 md:px-10 lg:px-12">
        <header className="mb-14 flex items-center justify-between rounded-2xl border border-white/10 bg-black/45 px-5 py-4 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <div className="h-6 w-6 rounded-sm bg-white" />
            <div>
              <p className="text-sm uppercase tracking-[0.3em] text-zinc-400">SEO Intelligence</p>
              <p className="text-sm text-zinc-200">Clarity-first technical audit</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden rounded-full border border-white/15 px-4 py-2 text-xs text-zinc-300 lg:block">
              Explain first, then diagnose, then prioritize
            </div>
            <Link
              href="/page-audit"
              className="rounded-full border border-white/20 px-4 py-2 text-xs text-zinc-200 transition hover:border-white/45"
            >
              Single Page Audit
            </Link>
          </div>
        </header>

        <section className="relative mb-10 overflow-hidden rounded-3xl border border-white/10 bg-black/55 p-8 md:p-12 lg:p-14">
          <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-white/5 blur-3xl" />
          <div className="absolute -bottom-20 left-1/3 h-56 w-56 rounded-full bg-blue-400/10 blur-3xl" />
          <div className="relative z-10 max-w-5xl">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs uppercase tracking-[0.2em] text-zinc-300">
              Phase 1
              <span className="h-1 w-1 rounded-full bg-zinc-400" />
              Domain + Sitemap + Technical Signals
            </p>
            <h1 className="text-4xl font-semibold leading-tight text-white md:text-6xl">
              Understand what is broken, where it is broken, and what to fix first.
            </h1>
            <p className="mt-5 max-w-4xl text-base text-zinc-300 md:text-lg">
              This dashboard is designed to make decisions easier, not dump metrics. It scores each area, explains what the score means,
              and lets you click into the exact pages causing each issue.
            </p>

            <form onSubmit={handleDomainScan} className="mt-9 flex flex-col gap-3 md:flex-row md:items-center">
              <input
                value={domainInput}
                onChange={(event) => setDomainInput(event.target.value)}
                className="h-12 w-full rounded-xl border border-white/20 bg-zinc-950/70 px-4 text-base text-zinc-100 outline-none transition focus:border-white/60"
                placeholder="example.com"
                required
              />
              <button
                type="submit"
                disabled={scanLoading}
                className="h-12 min-w-48 rounded-xl border border-white bg-white px-5 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {scanLoading ? "Scanning..." : "Start Domain Scan"}
              </button>
            </form>

            {scanError ? <p className="mt-4 text-sm text-red-300">{scanError}</p> : null}
          </div>
        </section>

        {scanData ? (
          <section className="mb-10 grid gap-5 lg:grid-cols-12">
            <article className="panel lg:col-span-4">
              <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Domain snapshot</p>
              <h2 className="mt-3 text-xl font-semibold text-white">First look at your website</h2>
              <p className="mt-2 text-sm text-zinc-400">This verifies the crawl entry point and basic indexability signals before deeper analysis.</p>

              <div className="mt-5 space-y-3 text-sm text-zinc-300">
                <p>
                  <span className="text-zinc-500">Normalized:</span> {scanData.normalized}
                </p>
                <p>
                  <span className="text-zinc-500">Final URL:</span> {scanData.finalUrl ?? "-"}
                </p>
                <p>
                  <span className="text-zinc-500">Homepage status:</span>{" "}
                  <span className={statusColor(scanData.status ?? 0)}>{scanData.status ? `HTTP ${scanData.status}` : "Not reachable"}</span>
                </p>
                <p>
                  <span className="text-zinc-500">Language:</span> {scanData.language ?? "-"}
                </p>
                <p>
                  <span className="text-zinc-500">Robots:</span> {scanData.robotsTxt.reachable ? "Reachable" : "Missing / blocked"}
                  {scanData.robotsTxt.status ? ` (HTTP ${scanData.robotsTxt.status})` : ""}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                {scanData.techStack.map((item) => (
                  <span key={item} className="chip">
                    {item}
                  </span>
                ))}
              </div>
            </article>

            <article className="panel lg:col-span-8">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Sitemap setup</p>
                  <h2 className="mt-3 text-xl font-semibold text-white">Confirm the URLs you want crawled</h2>
                  <p className="mt-2 text-sm text-zinc-400">
                    We auto-detect sitemaps, but this step lets you override and include additional sources.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addSitemapRow}
                  className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/40"
                >
                  + Add Sitemap
                </button>
              </div>

              <div className="mt-5 space-y-3">
                {sitemaps.map((sitemap) => (
                  <div key={sitemap.id} className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                      <label className="inline-flex items-center gap-2 text-zinc-300">
                        <input
                          type="checkbox"
                          checked={sitemap.selected}
                          onChange={(event) => updateSitemapRow(sitemap.id, { selected: event.target.checked })}
                        />
                        Use in crawl
                      </label>
                      <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-zinc-400">{sitemap.source}</span>
                      <span className={`rounded-md border px-2 py-0.5 ${sitemap.reachable ? "border-emerald-500/40 text-emerald-300" : "border-zinc-500/30 text-zinc-400"}`}>
                        {sitemap.reachable ? "reachable" : "unverified"}
                      </span>
                      {typeof sitemap.status === "number" ? <span className="text-zinc-500">HTTP {sitemap.status}</span> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        value={sitemap.url}
                        onChange={(event) => updateSitemapRow(sitemap.id, { url: event.target.value })}
                        className="h-10 flex-1 rounded-lg border border-white/15 bg-black/50 px-3 text-sm text-zinc-200 outline-none focus:border-white/50"
                        placeholder="https://example.com/sitemap.xml"
                      />
                      <button
                        type="button"
                        onClick={() => removeSitemapRow(sitemap.id)}
                        className="h-10 rounded-lg border border-white/15 px-3 text-xs text-zinc-300 hover:border-red-300/40 hover:text-red-200"
                      >
                        Remove
                      </button>
                    </div>
                    {sitemap.error ? <p className="mt-2 text-xs text-red-300">{sitemap.error}</p> : null}
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={runAudit}
                disabled={auditLoading}
                className="mt-5 h-12 w-full rounded-xl border border-white bg-white text-sm font-medium text-black hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {auditLoading ? "Crawling + Auditing..." : "Run Full Sitemap Audit"}
              </button>

              {auditError ? <p className="mt-3 text-sm text-red-300">{auditError}</p> : null}
            </article>
          </section>
        ) : null}

        {auditData ? (
          <section className="space-y-8">
            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-5">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Executive summary</p>
                <p className={`mt-4 text-7xl font-semibold leading-none ${gradeTone(auditData.summary.overallGrade)}`}>
                  {auditData.summary.overallGrade}
                </p>
                <p className="mt-3 text-lg text-zinc-100">Overall score {auditData.summary.overallScore}/100</p>
                <p className="mt-3 text-sm text-zinc-400">{scoreNarrative(auditData.summary.overallScore)}</p>
                <p className="mt-4 text-xs text-zinc-500">Generated {formatGeneratedAt(auditData.summary.generatedAt)}</p>

                <div className="mt-6 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Recommendations</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.summary.recommendationCount}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">URLs audited</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.summary.totalUrlsAudited}</p>
                  </div>
                </div>
              </article>

              <article className="panel lg:col-span-7">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Start here</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Highest-leverage actions first</h3>
                <p className="mt-2 text-sm text-zinc-400">
                  These are ranked by priority and impact so teams can execute in the right order.
                </p>

                <div className="mt-5 space-y-3">
                  {priorityRecommendations.map((recommendation) => (
                    <div key={recommendation.id} className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${priorityClass(recommendation.priority)}`}>
                          {recommendation.priority} priority
                        </span>
                        <span className="rounded-full border border-white/20 px-2 py-0.5 text-xs text-zinc-300">
                          {CATEGORY_LABELS[recommendation.category]}
                        </span>
                        <span className="text-xs text-zinc-500">{recommendation.pagesAffected} pages affected</span>
                      </div>
                      <p className="text-sm font-medium text-zinc-100">{recommendation.title}</p>
                      <p className="mt-1 text-xs text-zinc-400">{recommendation.action}</p>
                    </div>
                  ))}
                </div>
              </article>
            </section>

            <section>
              <div className="mb-4">
                <h3 className="text-2xl font-semibold text-white">Category report cards</h3>
                <p className="mt-2 text-sm text-zinc-400">
                  Click any card to open a focused list of pages causing that category score.
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {orderedCategoryScores.map((score) => {
                  const categoryPages = categoryToPagesMap.get(score.category) ?? [];
                  const avgIssues = average(categoryPages.map((page) => pageIssueCountByCategory(page, score.category)));

                  return (
                    <button
                      key={score.category}
                      type="button"
                      className="panel group text-left transition hover:border-white/35"
                      onClick={() => {
                        if (categoryPages.length === 0) {
                          return;
                        }

                        setDrilldown({
                          mode: "category",
                          category: score.category,
                          pages: categoryPages,
                        });
                      }}
                    >
                      <div className="mb-4 flex items-start justify-between">
                        <div>
                          <p className="text-sm text-zinc-300">{score.label}</p>
                          <p className={`mt-1 text-3xl font-semibold ${gradeTone(score.grade)}`}>{score.grade}</p>
                        </div>
                        <p className="text-xl font-semibold text-white">{score.score}</p>
                      </div>

                      <div className="mb-4 h-2 rounded-full bg-zinc-800">
                        <div className={`h-2 rounded-full ${scoreBarClass(score.score)}`} style={{ width: toPercent(score.score) }} />
                      </div>

                      <p className="text-xs text-zinc-400">{score.summary}</p>
                      <p className="mt-2 text-xs text-zinc-500">
                        {categoryPages.length} pages with issues • avg {avgIssues} category issues/page
                      </p>
                      <p className="mt-3 text-xs text-zinc-500 transition group-hover:text-zinc-300">
                        {categoryPages.length > 0 ? "Click to inspect affected pages" : "No impacted pages"}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            <section>
              <div className="mb-4">
                <h3 className="text-2xl font-semibold text-white">Issue intelligence</h3>
                <p className="mt-2 text-sm text-zinc-400">
                  These are the issues occurring most often. Click a card to see every impacted URL.
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {topIssues.map((issue) => {
                  const issuePages = issueToPagesMap.get(issue.code) ?? [];
                  const affectedPageTypes = [...new Set(issuePages.map((page) => page.pageType))].slice(0, 2);

                  return (
                    <button
                      key={issue.code}
                      type="button"
                      className="panel group text-left transition hover:border-white/35"
                      onClick={() =>
                        setDrilldown({
                          mode: "issue",
                          issue,
                          pages: issuePages,
                        })}
                    >
                      <div className="mb-3 flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${issueSeverityClass(issue.severity)}`}>
                          {issue.severity}
                        </span>
                        <span className="rounded-full border border-white/20 px-2 py-0.5 text-xs text-zinc-300">
                          {CATEGORY_LABELS[issue.category]}
                        </span>
                      </div>

                      <p className="text-base font-medium text-zinc-100">{issue.label}</p>
                      <p className="mt-2 text-sm text-zinc-400">Detected on {issue.count} pages.</p>
                      <p className="mt-2 text-xs text-zinc-500">
                        Most affected page types: {affectedPageTypes.length > 0 ? affectedPageTypes.join(" • ") : "Not available"}
                      </p>
                      <p className="mt-3 text-xs text-zinc-500 transition group-hover:text-zinc-300">
                        Click to open all affected pages
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-7">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Crawl story</p>
                <h3 className="mt-3 text-xl font-semibold text-white">What the data is telling you right now</h3>
                <p className="mt-2 text-sm text-zinc-300">{crawlNarrative}</p>

                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Thin content pages</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.contentSummary.pagesWithThinContent}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">No title pages</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.contentSummary.pagesWithNoTitle}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">No meta description</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.contentSummary.pagesWithNoMetaDescription}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Avg response time</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.performanceSummary.averageResponseTimeMs}ms</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Avg HTML payload</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.performanceSummary.averageHtmlKb}KB</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Orphan candidates</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.summary.orphanPages}</p>
                  </div>
                </div>
              </article>

              <article className="panel lg:col-span-5">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Structured data coverage</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Which schemas are actually present</h3>
                <p className="mt-2 text-sm text-zinc-400">
                  This shows real schema types discovered across crawled pages, not just a yes/no flag.
                </p>

                <div className="mt-5 space-y-3">
                  {auditData.schemaTypeDistribution.length === 0 ? (
                    <p className="text-sm text-zinc-400">No schema types detected.</p>
                  ) : (
                    auditData.schemaTypeDistribution.slice(0, 10).map((schema) => {
                      const percentage = Math.round((schema.count / Math.max(1, auditData.summary.totalUrlsAudited)) * 100);
                      return (
                        <div key={schema.segment}>
                          <div className="mb-1 flex items-center justify-between text-sm text-zinc-300">
                            <span>{schema.segment}</span>
                            <span>
                              {schema.count} pages ({percentage}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-zinc-800">
                            <div className="h-2 rounded-full bg-emerald-300" style={{ width: toPercent(percentage) }} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </article>
            </section>

            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Social + trust signals</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Brand discoverability and metadata readiness</h3>
                <p className="mt-2 text-sm text-zinc-400">
                  These checks help assess social snippet quality and domain trust signals that are available for free.
                </p>

                <div className="mt-5 grid gap-3 sm:grid-cols-2 text-sm">
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Open Graph pages</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.socialSummary.openGraphPages}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">X card pages</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{auditData.socialSummary.twitterCardPages}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">SPF record</p>
                    <p className="mt-1 text-lg font-semibold text-white">
                      {auditData.technologySummary.hasSpfRecord ? "Detected" : "Missing"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">DMARC record</p>
                    <p className="mt-1 text-lg font-semibold text-white">
                      {auditData.technologySummary.hasDmarcRecord ? "Detected" : "Missing"}
                    </p>
                  </div>
                </div>
              </article>

              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Page risk queue</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Pages most likely hurting site quality</h3>
                <p className="mt-2 text-sm text-zinc-400">
                  Start with these URLs if your team has limited bandwidth this week.
                </p>

                <div className="mt-5 space-y-2">
                  {topProblemPages.map((page) => (
                    <div key={page.url} className="rounded-lg border border-white/10 bg-zinc-900/45 px-3 py-2">
                      <div className="flex items-center justify-between gap-3">
                        <p className="max-w-[70%] truncate text-sm text-zinc-200" title={page.url}>
                          {page.url}
                        </p>
                        <span className="rounded-md border border-white/20 px-2 py-0.5 text-xs text-zinc-300">Risk {page.riskScore}</span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-500">
                        Status {page.status || "-"} • {page.issueCount} issues • critical {page.criticalIssues}
                      </p>
                    </div>
                  ))}
                </div>
              </article>
            </section>

            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-7">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Technical pass-rate lens</p>
                <h3 className="mt-3 text-xl font-semibold text-white">How consistently templates meet SEO basics</h3>
                <p className="mt-2 text-sm text-zinc-400">
                  Use these bars to understand whether issues are isolated or systemic across the site.
                </p>

                <div className="mt-5 space-y-3">
                  {auditData.passRates.map((item) => (
                    <div key={item.label}>
                      <div className="mb-1 flex items-center justify-between text-sm text-zinc-300">
                        <span>{item.label}</span>
                        <span>
                          {item.pass}/{item.total} ({item.percentage}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-zinc-800">
                        <div className={`h-2 rounded-full ${scoreBarClass(item.percentage)}`} style={{ width: toPercent(item.percentage) }} />
                      </div>
                    </div>
                  ))}
                </div>
              </article>

              <article className="panel lg:col-span-5">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Free features</p>
                <h3 className="mt-3 text-xl font-semibold text-white">What this audit gives you without paid APIs</h3>
                <p className="mt-2 text-sm text-zinc-400">
                  These are signals already included in your current phase-1 implementation.
                </p>

                <div className="mt-5 space-y-2">
                  {auditData.freeFeatureHighlights.slice(0, 8).map((item) => (
                    <p key={item} className="rounded-lg border border-white/10 bg-zinc-900/45 px-3 py-2 text-sm text-zinc-300">
                      {item}
                    </p>
                  ))}
                </div>
              </article>
            </section>

            <section className="panel overflow-hidden">
              <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Page explorer</p>
              <h3 className="mt-3 text-xl font-semibold text-white">Top pages by issue volume</h3>
              <p className="mt-2 text-sm text-zinc-400">
                This is your tactical list for execution. Sort your backlog from this table.
              </p>

              <div className="mt-5 max-h-[620px] overflow-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
                  <thead className="sticky top-0 bg-zinc-950/95 text-xs uppercase tracking-wide text-zinc-400 backdrop-blur">
                    <tr>
                      <th className="px-3 py-2">URL</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Issues</th>
                      <th className="px-3 py-2">Schema</th>
                      <th className="px-3 py-2">Title</th>
                      <th className="px-3 py-2">Meta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((page) => (
                      <tr key={page.finalUrl} className="border-t border-white/10 text-zinc-200">
                        <td className="px-3 py-2">
                          <div className="max-w-[460px] truncate" title={page.finalUrl}>
                            {page.finalUrl}
                          </div>
                        </td>
                        <td className={`px-3 py-2 font-medium ${statusColor(page.status)}`}>{page.status || "-"}</td>
                        <td className="px-3 py-2 text-zinc-300">{page.pageType}</td>
                        <td className="px-3 py-2 text-zinc-300">{page.issues.length}</td>
                        <td className="px-3 py-2 text-zinc-300">{page.schemaTypes.length > 0 ? page.schemaTypes.slice(0, 2).join(", ") : "-"}</td>
                        <td className="px-3 py-2 text-zinc-300">{page.titleLength}</td>
                        <td className="px-3 py-2 text-zinc-300">{page.metaDescriptionLength}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </section>
        ) : null}
      </div>

      {drilldown ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm md:items-center"
          onClick={() => setDrilldown(null)}
          role="presentation"
        >
          <article
            className="max-h-[88vh] w-full max-w-5xl overflow-hidden rounded-2xl border border-white/15 bg-[#0b0b0b] shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="border-b border-white/10 px-5 py-4">
              {drilldown.mode === "issue" ? (
                <>
                  <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Issue drilldown</p>
                  <h3 className="mt-2 text-xl font-semibold text-white">{drilldown.issue.label}</h3>
                  <p className="mt-1 text-sm text-zinc-400">
                    {drilldown.pages.length} affected pages. Use this list directly as a fix queue.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Category drilldown</p>
                  <h3 className="mt-2 text-xl font-semibold text-white">{CATEGORY_LABELS[drilldown.category]}</h3>
                  <p className="mt-1 text-sm text-zinc-400">
                    {drilldown.pages.length} pages with issues in this category.
                  </p>
                </>
              )}
            </header>

            <div className="max-h-[70vh] overflow-auto px-5 py-4">
              {drilldown.pages.length === 0 ? (
                <p className="text-sm text-zinc-400">No affected pages found for this drilldown.</p>
              ) : (
                <div className="space-y-3">
                  {drilldown.pages.map((page) => {
                    const issues = drilldown.mode === "issue"
                      ? page.issues.filter((issue) => issue.code === drilldown.issue.code)
                      : page.issues.filter((issue) => issue.category === drilldown.category);

                    return (
                      <article key={`${drilldown.mode}-${page.finalUrl}`} className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <a
                            href={page.finalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="max-w-[72%] truncate text-sm font-medium text-zinc-100 hover:text-white"
                            title={page.finalUrl}
                          >
                            {page.finalUrl}
                          </a>
                          <div className="flex items-center gap-2 text-xs">
                            <span className={`rounded-md border border-white/20 px-2 py-0.5 ${statusColor(page.status)}`}>
                              HTTP {page.status || "-"}
                            </span>
                            <span className="rounded-md border border-white/20 px-2 py-0.5 text-zinc-300">{page.pageType}</span>
                          </div>
                        </div>

                        <p className="text-xs text-zinc-400">
                          {issues.length} matching issue{issues.length === 1 ? "" : "s"} on this page
                        </p>

                        <div className="mt-3 grid gap-2 md:grid-cols-2">
                          {issues.slice(0, 4).map((issue) => (
                            <div key={`${page.finalUrl}-${issue.code}-${issue.details}`} className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-2">
                              <p className="text-xs font-medium text-zinc-200">{issue.label}</p>
                              <p className="mt-1 text-xs text-zinc-500">{issue.details}</p>
                            </div>
                          ))}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            <footer className="border-t border-white/10 px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-white/20 px-3 py-1.5 text-sm text-zinc-200 hover:border-white/40"
                onClick={() => setDrilldown(null)}
              >
                Close
              </button>
            </footer>
          </article>
        </div>
      ) : null}
    </div>
  );
}
