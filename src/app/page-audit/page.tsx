"use client";

import Link from "next/link";
import { FormEvent, useMemo, useState } from "react";

import type { PageAuditCheck, PageCheckCategory, SinglePageAuditResult } from "@/lib/seo/types";

type PageAuditApiResponse = {
  data?: SinglePageAuditResult;
  error?: string;
};

const CHECK_CATEGORY_LABELS: Record<PageCheckCategory, string> = {
  crawl: "Crawl",
  indexability: "Indexability",
  metadata: "Metadata",
  content: "Content",
  links: "Links",
  schema: "Schema",
  social: "Social",
  security: "Security",
  googlebot: "Googlebot",
};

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

function scoreBarClass(score: number): string {
  if (score >= 85) {
    return "bg-emerald-300";
  }

  if (score >= 65) {
    return "bg-amber-300";
  }

  return "bg-red-400";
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

function checkStatusClass(status: PageAuditCheck["status"]): string {
  if (status === "pass") {
    return "border-emerald-500/45 bg-emerald-500/15 text-emerald-200";
  }

  if (status === "warning") {
    return "border-amber-500/45 bg-amber-500/15 text-amber-200";
  }

  if (status === "fail") {
    return "border-red-500/45 bg-red-500/15 text-red-200";
  }

  return "border-zinc-500/35 bg-zinc-500/10 text-zinc-300";
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }

  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }

  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function toPercent(value: number): string {
  return `${Math.max(0, Math.min(100, value))}%`;
}

function formatIsoDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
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

function boolClass(value: boolean): string {
  return value ? "text-emerald-300" : "text-red-300";
}

function severityClass(severity: SinglePageAuditResult["page"]["issues"][number]["severity"]): string {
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

export default function PageAuditPage() {
  const [urlInput, setUrlInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SinglePageAuditResult | null>(null);

  const checksByCategory = useMemo(() => {
    if (!result) {
      return [];
    }

    const buckets = new Map<PageCheckCategory, PageAuditCheck[]>();
    for (const check of result.checks) {
      const list = buckets.get(check.category) ?? [];
      list.push(check);
      buckets.set(check.category, list);
    }

    return [...buckets.entries()];
  }, [result]);

  async function runPageAudit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/run-page-audit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url: urlInput,
        }),
      });

      const payload = (await response.json()) as PageAuditApiResponse;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error ?? "Single page audit failed.");
      }

      setResult(payload.data);
    } catch (auditError) {
      setError(auditError instanceof Error ? auditError.message : "Unexpected error while running page audit.");
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#040404] text-zinc-100">
      <div className="grid-overlay pointer-events-none fixed inset-0 opacity-50" />
      <div className="mx-auto w-full max-w-[1440px] px-6 pb-24 pt-8 md:px-10 lg:px-12">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/45 px-5 py-4 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <div className="h-6 w-6 rounded-sm bg-white" />
            <div>
              <p className="text-sm uppercase tracking-[0.3em] text-zinc-400">SEO Intelligence</p>
              <p className="text-sm text-zinc-200">Single-page deep audit</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="rounded-lg border border-white/20 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-white/45"
            >
              Domain Audit
            </Link>
            <span className="rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs text-zinc-200">
              One URL Report
            </span>
          </div>
        </header>

        <section className="relative mb-8 overflow-hidden rounded-3xl border border-white/10 bg-black/55 p-8 md:p-12 lg:p-14">
          <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-white/5 blur-3xl" />
          <div className="absolute -bottom-20 left-1/3 h-56 w-56 rounded-full bg-blue-400/10 blur-3xl" />
          <div className="relative z-10 max-w-5xl">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs uppercase tracking-[0.2em] text-zinc-300">
              Deep Inspection
              <span className="h-1 w-1 rounded-full bg-zinc-400" />
              Redirects, Indexability, Schema, Googlebot
            </p>
            <h1 className="text-4xl font-semibold leading-tight text-white md:text-6xl">
              Complete SEO report for a single page URL.
            </h1>
            <p className="mt-5 max-w-4xl text-base text-zinc-300 md:text-lg">
              This report checks crawl response, redirects, meta tags, schema quality, content depth, links, social tags, security headers,
              and a Googlebot request comparison to surface real indexing risk.
            </p>

            <form onSubmit={runPageAudit} className="mt-9 flex flex-col gap-3 md:flex-row md:items-center">
              <input
                value={urlInput}
                onChange={(event) => setUrlInput(event.target.value)}
                className="h-12 w-full rounded-xl border border-white/20 bg-zinc-950/70 px-4 text-base text-zinc-100 outline-none transition focus:border-white/60"
                placeholder="https://example.com/page"
                required
              />
              <button
                type="submit"
                disabled={loading}
                className="h-12 min-w-44 rounded-xl border border-white bg-white px-5 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? "Auditing..." : "Run Page Audit"}
              </button>
            </form>
            {error ? <p className="mt-4 text-sm text-red-300">{error}</p> : null}
          </div>
        </section>

        {result ? (
          <section className="space-y-8">
            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Overall grade</p>
                <p className={`mt-3 text-7xl font-semibold leading-none ${gradeTone(result.summary.overallGrade)}`}>
                  {result.summary.overallGrade}
                </p>
                <p className="mt-3 text-lg text-zinc-100">Score {result.summary.overallScore}/100</p>
                <div className="mt-4 h-2 rounded-full bg-zinc-800">
                  <div className={`h-2 rounded-full ${scoreBarClass(result.summary.overallScore)}`} style={{ width: toPercent(result.summary.overallScore) }} />
                </div>
                <p className="mt-4 text-xs text-zinc-500">Generated {formatIsoDate(result.summary.generatedAt)}</p>

                <div className="mt-5 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-2 text-emerald-200">
                    Pass {result.summary.passChecks}
                  </div>
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-2 text-amber-200">
                    Warning {result.summary.warningChecks}
                  </div>
                  <div className="rounded-lg border border-red-500/25 bg-red-500/10 p-2 text-red-200">
                    Fail {result.summary.failChecks}
                  </div>
                  <div className="rounded-lg border border-zinc-500/30 bg-zinc-500/10 p-2 text-zinc-300">
                    Info {result.summary.infoChecks}
                  </div>
                </div>
              </article>

              <article className="panel lg:col-span-8">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Crawl snapshot</p>
                <h2 className="mt-3 text-xl font-semibold text-white">Request + redirect + indexability overview</h2>
                <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Final status</p>
                    <p className={`mt-1 text-xl font-semibold ${statusColor(result.status)}`}>HTTP {result.status || "-"}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Response time</p>
                    <p className="mt-1 text-xl font-semibold text-white">{result.responseTimeMs}ms</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Redirect hops</p>
                    <p className="mt-1 text-xl font-semibold text-white">{result.redirectCount}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Indexable</p>
                    <p className={`mt-1 text-xl font-semibold ${boolClass(result.indexability.indexable)}`}>
                      {result.indexability.indexable ? "Yes" : "No"}
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-2 text-sm text-zinc-300">
                  <p>
                    <span className="text-zinc-500">Input URL:</span> {result.inputUrl}
                  </p>
                  <p>
                    <span className="text-zinc-500">Normalized:</span> {result.normalizedUrl}
                  </p>
                  <p>
                    <span className="text-zinc-500">Final URL:</span> {result.finalUrl}
                  </p>
                  <p>
                    <span className="text-zinc-500">Page type:</span> {result.pageType}
                  </p>
                </div>
              </article>
            </section>

            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-7">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Redirect chain</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Every redirect hop before final URL</h3>
                {result.redirects.length === 0 ? (
                  <p className="mt-3 text-sm text-zinc-400">No redirects detected before final response.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {result.redirects.map((hop, index) => (
                      <div key={`${hop.from}-${hop.to}-${hop.status}`} className="rounded-lg border border-white/10 bg-zinc-900/45 p-3 text-sm">
                        <p className="text-zinc-500">Hop {index + 1}</p>
                        <p className="mt-1 text-zinc-300">From: {hop.from}</p>
                        <p className="mt-1 text-zinc-300">To: {hop.to}</p>
                        <p className={`mt-1 font-medium ${statusColor(hop.status)}`}>HTTP {hop.status}</p>
                      </div>
                    ))}
                  </div>
                )}
              </article>

              <article className="panel lg:col-span-5">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Indexability signals</p>
                <h3 className="mt-3 text-xl font-semibold text-white">How Google likely sees crawl eligibility</h3>
                <div className="mt-4 space-y-2 text-sm">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">robots.txt status</p>
                    <p className="mt-1 text-zinc-200">
                      {result.robotsEvaluation.robotsTxtReachable
                        ? `Reachable (HTTP ${result.robotsEvaluation.robotsTxtStatus ?? "-"})`
                        : "Missing or unreachable"}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">{result.robotsEvaluation.robotsTxtUrl}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Googlebot block</p>
                    <p className={`mt-1 font-medium ${boolClass(!result.robotsEvaluation.blockedForGooglebot)}`}>
                      {result.robotsEvaluation.blockedForGooglebot ? "Blocked" : "Not blocked"}
                    </p>
                    {result.robotsEvaluation.matchedRule ? (
                      <p className="mt-1 text-xs text-zinc-500">Matched rule: {result.robotsEvaluation.matchedRule}</p>
                    ) : null}
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Noindex directives</p>
                    <p className="mt-1 text-zinc-200">
                      Meta: {result.indexability.noindexMeta ? "Yes" : "No"} | Header: {result.indexability.noindexHeader ? "Yes" : "No"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Canonical alignment</p>
                    <p className="mt-1 text-zinc-200">
                      {result.indexability.canonical
                        ? result.indexability.canonicalMatchesFinalUrl ? "Canonical matches final URL" : "Canonical points elsewhere"
                        : "Canonical missing"}
                    </p>
                    {result.indexability.canonical ? (
                      <p className="mt-1 break-all text-xs text-zinc-500">{result.indexability.canonical}</p>
                    ) : null}
                  </div>
                </div>
              </article>
            </section>

            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Meta + SERP preview</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Title, description, and snippet-readiness</h3>
                <div className="mt-4 space-y-3">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Title ({result.meta.titleLength})</p>
                    <p className="mt-1 text-sm text-zinc-200">{result.meta.title || "Missing"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Meta description ({result.meta.metaDescriptionLength})</p>
                    <p className="mt-1 text-sm text-zinc-200">{result.meta.metaDescription || "Missing"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Google-like snippet preview</p>
                    <p className="mt-2 text-sm font-medium text-blue-300">{result.serpPreview.title}</p>
                    <p className="mt-1 break-all text-xs text-emerald-300">{result.finalUrl}</p>
                    <p className="mt-1 text-sm text-zinc-300">{result.serpPreview.description}</p>
                    <p className="mt-2 text-xs text-zinc-500">
                      Title truncation risk: {result.serpPreview.titleLikelyTruncated ? "High" : "Low"} | Description truncation risk:{" "}
                      {result.serpPreview.descriptionLikelyTruncated ? "High" : "Low"}
                    </p>
                  </div>
                </div>
              </article>

              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Document metadata</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Page setup and template-level metadata</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Language</p>
                    <p className="mt-1 text-zinc-200">{result.meta.lang || "Missing"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Charset</p>
                    <p className="mt-1 text-zinc-200">{result.meta.charset || "Missing"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Viewport</p>
                    <p className="mt-1 text-zinc-200">{result.meta.viewport || "Missing"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">hreflang links</p>
                    <p className="mt-1 text-zinc-200">{result.meta.hreflangLinks}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Favicon</p>
                    <p className={`mt-1 ${boolClass(result.meta.hasFavicon)}`}>{result.meta.hasFavicon ? "Present" : "Missing"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Manifest</p>
                    <p className={`mt-1 ${boolClass(result.meta.hasManifest)}`}>{result.meta.hasManifest ? "Present" : "Missing"}</p>
                  </div>
                </div>
              </article>
            </section>

            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Content diagnostics</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Words, structure, media accessibility</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Word count</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.content.wordCount}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Paragraphs</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.content.paragraphCount}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Sentences</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.content.sentenceCount}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Avg words / sentence</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.content.averageWordsPerSentence}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Rendered text ratio</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.content.renderedTextRatio}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">HTML size</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{formatBytes(result.content.htmlSizeBytes)}</p>
                  </div>
                </div>

                <div className="mt-4 rounded-lg border border-white/10 bg-zinc-900/45 p-3 text-sm text-zinc-300">
                  <p>
                    Headings: H1 {result.content.headingCounts.h1} | H2 {result.content.headingCounts.h2} | H3 {result.content.headingCounts.h3}
                    {" | "}H4 {result.content.headingCounts.h4} | H5 {result.content.headingCounts.h5} | H6 {result.content.headingCounts.h6}
                  </p>
                  <p className="mt-2">
                    Images: {result.content.images} total, {result.content.imagesMissingAlt} missing alt text
                  </p>
                </div>
              </article>

              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Link signals</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Internal/external linking profile on this page</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Total links</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.links.totalLinks}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Internal links</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.links.internalLinks}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">External links</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.links.externalLinks}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Nofollow external</p>
                    <p className="mt-1 text-2xl font-semibold text-white">{result.links.externalNofollowLinks}</p>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-xs uppercase tracking-wide text-zinc-500">Internal URL sample</p>
                    {result.links.outgoingInternalUrls.length === 0 ? (
                      <p className="mt-2 text-sm text-zinc-400">No internal links detected.</p>
                    ) : (
                      <div className="mt-2 max-h-32 overflow-auto space-y-1">
                        {result.links.outgoingInternalUrls.slice(0, 12).map((url) => (
                          <p key={url} className="truncate text-sm text-zinc-300" title={url}>
                            {url}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-xs uppercase tracking-wide text-zinc-500">External domains</p>
                    {result.links.externalDomains.length === 0 ? (
                      <p className="mt-2 text-sm text-zinc-400">No external domains detected.</p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {result.links.externalDomains.slice(0, 16).map((domain) => (
                          <span key={domain} className="chip">
                            {domain}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            </section>

            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Schema report</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Structured data coverage and parse quality</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Schema detected</p>
                    <p className={`mt-1 font-semibold ${boolClass(result.schema.hasSchema)}`}>
                      {result.schema.hasSchema ? "Yes" : "No"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Schema blocks</p>
                    <p className="mt-1 font-semibold text-zinc-100">{result.schema.schemaBlocks}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Valid JSON-LD</p>
                    <p className="mt-1 font-semibold text-zinc-100">{result.schema.jsonLdValidBlocks}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Invalid JSON-LD</p>
                    <p className={`mt-1 font-semibold ${result.schema.jsonLdInvalidBlocks > 0 ? "text-red-300" : "text-zinc-100"}`}>
                      {result.schema.jsonLdInvalidBlocks}
                    </p>
                  </div>
                </div>

                {result.schema.schemaTypes.length > 0 ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {result.schema.schemaTypes.map((schemaType) => (
                      <span key={schemaType} className="chip">
                        {schemaType}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-zinc-400">No schema types extracted.</p>
                )}

                {result.schema.jsonLdErrors.length > 0 ? (
                  <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3">
                    <p className="text-xs uppercase tracking-wide text-red-200">JSON-LD parse errors</p>
                    <div className="mt-2 space-y-1 text-xs text-red-100">
                      {result.schema.jsonLdErrors.map((entry) => (
                        <p key={entry}>{entry}</p>
                      ))}
                    </div>
                  </div>
                ) : null}
              </article>

              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Social + security</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Preview metadata and response hardening</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Open Graph</p>
                    <p className={`mt-1 ${boolClass(result.social.hasOpenGraph)}`}>
                      {result.social.hasOpenGraph ? "Present" : "Missing"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Twitter card</p>
                    <p className={`mt-1 ${boolClass(result.social.hasTwitterCard)}`}>
                      {result.social.hasTwitterCard ? "Present" : "Missing"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Strict-Transport-Security</p>
                    <p className={`mt-1 ${boolClass(Boolean(result.security.strictTransportSecurity))}`}>
                      {result.security.strictTransportSecurity ? "Present" : "Missing"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Content-Security-Policy</p>
                    <p className={`mt-1 ${boolClass(Boolean(result.security.contentSecurityPolicy))}`}>
                      {result.security.contentSecurityPolicy ? "Present" : "Missing"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">X-Frame-Options</p>
                    <p className={`mt-1 ${boolClass(Boolean(result.security.xFrameOptions))}`}>
                      {result.security.xFrameOptions ? "Present" : "Missing"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">X-Content-Type-Options</p>
                    <p className={`mt-1 ${boolClass(Boolean(result.security.xContentTypeOptions))}`}>
                      {result.security.xContentTypeOptions ? "Present" : "Missing"}
                    </p>
                  </div>
                </div>

                <div className="mt-4 rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                  <p className="text-xs uppercase tracking-wide text-zinc-500">Open Graph tags found</p>
                  {Object.keys(result.social.openGraphTags).length === 0 ? (
                    <p className="mt-2 text-sm text-zinc-400">No Open Graph tags parsed.</p>
                  ) : (
                    <div className="mt-2 space-y-1 text-xs text-zinc-300">
                      {Object.entries(result.social.openGraphTags).slice(0, 8).map(([key, value]) => (
                        <p key={key} className="truncate" title={`${key}: ${value}`}>
                          <span className="text-zinc-500">{key}</span>: {value}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            </section>

            <section className="grid gap-5 lg:grid-cols-12">
              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Googlebot comparison</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Browser request vs Googlebot request</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Googlebot fetch</p>
                    <p className={`mt-1 ${boolClass(result.googlebot.fetched)}`}>{result.googlebot.fetched ? "Succeeded" : "Failed"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Googlebot status</p>
                    <p className={`mt-1 ${statusColor(result.googlebot.status)}`}>{result.googlebot.status || "-"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Status parity</p>
                    <p className={`mt-1 ${boolClass(result.googlebot.sameStatus)}`}>{result.googlebot.sameStatus ? "Match" : "Mismatch"}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                    <p className="text-zinc-500">Final URL parity</p>
                    <p className={`mt-1 ${boolClass(result.googlebot.sameFinalUrl)}`}>{result.googlebot.sameFinalUrl ? "Match" : "Mismatch"}</p>
                  </div>
                </div>

                <div className="mt-4 rounded-lg border border-white/10 bg-zinc-900/45 p-3 text-sm text-zinc-300">
                  <p>
                    HTML parity ratio: <span className="font-medium text-white">{result.googlebot.htmlParityRatio}</span>
                  </p>
                  <p className="mt-1 truncate" title={result.googlebot.finalUrl || "-"}>
                    Googlebot final URL: {result.googlebot.finalUrl || "-"}
                  </p>
                  {result.googlebot.error ? <p className="mt-1 text-red-300">{result.googlebot.error}</p> : null}
                  {result.googlebot.notes.length > 0 ? (
                    <div className="mt-2 space-y-1 text-xs text-zinc-400">
                      {result.googlebot.notes.map((note) => (
                        <p key={note}>{note}</p>
                      ))}
                    </div>
                  ) : null}
                </div>
              </article>

              <article className="panel lg:col-span-6">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Prioritized actions</p>
                <h3 className="mt-3 text-xl font-semibold text-white">Recommended fixes in execution order</h3>
                {result.prioritizedActions.length === 0 ? (
                  <p className="mt-4 text-sm text-zinc-400">No actions generated. This page looks clean.</p>
                ) : (
                  <div className="mt-4 space-y-2">
                    {result.prioritizedActions.map((action, index) => (
                      <div key={action} className="rounded-lg border border-white/10 bg-zinc-900/45 px-3 py-2 text-sm text-zinc-200">
                        <span className="mr-2 text-zinc-500">{index + 1}.</span>
                        {action}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            </section>

            <section className="panel">
              <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Checks matrix</p>
              <h3 className="mt-3 text-xl font-semibold text-white">All automated checks grouped by category</h3>
              <div className="mt-4 space-y-5">
                {checksByCategory.map(([category, checks]) => (
                  <div key={category}>
                    <p className="mb-2 text-xs uppercase tracking-wide text-zinc-500">{CHECK_CATEGORY_LABELS[category]}</p>
                    <div className="grid gap-2 md:grid-cols-2">
                      {checks.map((check) => (
                        <article key={check.id} className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                          <div className="mb-2 flex items-center gap-2">
                            <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${checkStatusClass(check.status)}`}>
                              {check.status}
                            </span>
                            <p className="text-sm font-medium text-zinc-200">{check.label}</p>
                          </div>
                          <p className="text-xs text-zinc-400">{check.details}</p>
                          {check.recommendation ? <p className="mt-2 text-xs text-zinc-500">Action: {check.recommendation}</p> : null}
                        </article>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel">
              <p className="text-xs uppercase tracking-[0.18em] text-zinc-400">Issue list</p>
              <h3 className="mt-3 text-xl font-semibold text-white">Detected SEO issues from page parser</h3>
              {result.page.issues.length === 0 ? (
                <p className="mt-4 text-sm text-zinc-400">No parser issues detected.</p>
              ) : (
                <div className="mt-4 grid gap-2 md:grid-cols-2">
                  {result.page.issues.map((issue) => (
                    <article key={`${issue.code}-${issue.details}`} className="rounded-lg border border-white/10 bg-zinc-900/45 p-3">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${severityClass(issue.severity)}`}>
                          {issue.severity}
                        </span>
                        <span className="rounded-full border border-white/20 px-2 py-0.5 text-xs text-zinc-300">{issue.category}</span>
                      </div>
                      <p className="text-sm font-medium text-zinc-200">{issue.label}</p>
                      <p className="mt-1 text-xs text-zinc-400">{issue.details}</p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </section>
        ) : null}
      </div>
    </div>
  );
}
