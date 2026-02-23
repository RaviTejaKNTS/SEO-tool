import { lookup, resolveNs, resolveTxt } from "node:dns/promises";

import { load } from "cheerio";
import { XMLParser } from "fast-xml-parser";

import type {
  AuditCategory,
  CategoryScore,
  ContentSummary,
  DomainSummary,
  IssueAggregate,
  IssueSeverity,
  LinkSummary,
  PageAudit,
  PageIssue,
  PageTypeIssueSummary,
  PassRate,
  PerformanceSummary,
  PageAuditCheck,
  PageCheckStatus,
  ProblemPage,
  Recommendation,
  RecommendationPriority,
  RedirectHop,
  RobotsEvaluation,
  SegmentNode,
  SitemapCandidate,
  SitemapSource,
  SinglePageAuditResult,
  SiteAuditResult,
  SocialPlatform,
  SocialSummary,
  StatusBucket,
  TechnologySummary,
  UrlPatternSignals,
} from "@/lib/seo/types";

const USER_AGENT = "SEO-Tool-Crawler/2.0 (+https://localhost)";
const GOOGLEBOT_USER_AGENT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 8;
const MAX_SITEMAPS_TO_PROCESS = 35;
const MAX_URLS_TO_AUDIT = 220;
const MAX_OUTGOING_INTERNAL_LINKS = 400;
const PAGE_CRAWL_CONCURRENCY = 6;
const ISSUE_EXAMPLE_LIMIT = 6;
const RECOMMENDATION_LIMIT = 24;

const SOCIAL_PLATFORMS: SocialPlatform[] = ["facebook", "x", "instagram", "linkedin", "youtube"];

const CATEGORY_LABELS: Record<AuditCategory, string> = {
  "on-page": "On-Page SEO",
  links: "Links",
  usability: "Usability",
  performance: "Performance",
  social: "Social",
  other: "Other",
};

const PRIORITY_ORDER: Record<RecommendationPriority, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

interface FetchTraceResult {
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  body: string;
  redirects: RedirectHop[];
  responseTimeMs: number;
}

interface FetchTraceOptions {
  userAgent?: string;
  acceptLanguage?: string;
}

interface RobotsRuleGroup {
  agents: string[];
  allow: string[];
  disallow: string[];
}

interface ParsedSitemap {
  urls: string[];
  nestedSitemaps: string[];
}

interface AggregatedIssues {
  issueBreakdown: IssueAggregate[];
  severityBreakdown: Record<IssueSeverity, number>;
  issueExamples: Record<string, string[]>;
}

interface DomainNetworkSignals {
  dnsServers: string[];
  ipAddresses: string[];
  hasSpfRecord: boolean;
  hasDmarcRecord: boolean;
}

interface CategoryComputation {
  category: AuditCategory;
  score: number;
}

interface RecommendationTemplate {
  title: string;
  category: AuditCategory;
  priority: RecommendationPriority;
  effortScore: number;
  confidenceScore: number;
  rationale: string;
  action: string;
}

const ISSUE_RECOMMENDATION_TEMPLATES: Record<string, RecommendationTemplate> = {
  crawl_failure: {
    title: "Fix crawl failures on indexed URLs",
    category: "performance",
    priority: "high",
    effortScore: 45,
    confidenceScore: 95,
    rationale: "Failed requests block search bots from understanding and indexing content.",
    action: "Investigate server/runtime errors, deployment logs, and DNS/connectivity failures.",
  },
  server_error: {
    title: "Eliminate 5xx server errors",
    category: "performance",
    priority: "high",
    effortScore: 55,
    confidenceScore: 95,
    rationale: "Server errors directly impact crawlability and user trust.",
    action: "Fix unstable routes, monitor uptime, and add alerts for repeated 5xx responses.",
  },
  client_error: {
    title: "Resolve 4xx pages in sitemap",
    category: "links",
    priority: "high",
    effortScore: 40,
    confidenceScore: 92,
    rationale: "Broken pages waste crawl budget and degrade internal link equity.",
    action: "Restore pages, update links, or 301 redirect retired URLs to relevant destinations.",
  },
  long_redirect_chain: {
    title: "Shorten redirect chains",
    category: "performance",
    priority: "medium",
    effortScore: 38,
    confidenceScore: 90,
    rationale: "Multiple redirects increase latency and can dilute crawl efficiency.",
    action: "Update links and canonicals to point directly to final destination URLs.",
  },
  missing_title: {
    title: "Add unique title tags",
    category: "on-page",
    priority: "high",
    effortScore: 30,
    confidenceScore: 96,
    rationale: "Title tags are foundational for ranking relevance and SERP click-through.",
    action: "Write intent-matched titles around 50-60 characters for every important URL.",
  },
  title_length: {
    title: "Standardize title length",
    category: "on-page",
    priority: "medium",
    effortScore: 25,
    confidenceScore: 88,
    rationale: "Very short or very long titles reduce search snippet quality.",
    action: "Keep most titles in a consistent range to improve snippet control.",
  },
  missing_meta_description: {
    title: "Add meta descriptions",
    category: "on-page",
    priority: "medium",
    effortScore: 24,
    confidenceScore: 85,
    rationale: "Descriptions improve SERP messaging and click behavior.",
    action: "Write unique, value-focused descriptions between 120-160 characters.",
  },
  meta_description_length: {
    title: "Refine meta description length",
    category: "on-page",
    priority: "low",
    effortScore: 20,
    confidenceScore: 78,
    rationale: "Length control reduces truncation risk and improves snippet readability.",
    action: "Trim overly long descriptions and expand short ones with clear value propositions.",
  },
  missing_h1: {
    title: "Add clear H1 headings",
    category: "on-page",
    priority: "high",
    effortScore: 28,
    confidenceScore: 94,
    rationale: "A missing H1 weakens topical clarity for users and search engines.",
    action: "Ensure every key page has exactly one clear, intent-focused H1.",
  },
  multiple_h1: {
    title: "Use one primary H1 per page",
    category: "on-page",
    priority: "medium",
    effortScore: 18,
    confidenceScore: 88,
    rationale: "Multiple H1 tags can dilute the page's primary topic signal.",
    action: "Retain one H1 and demote additional headline blocks to H2/H3.",
  },
  missing_canonical: {
    title: "Add canonical tags",
    category: "on-page",
    priority: "medium",
    effortScore: 22,
    confidenceScore: 88,
    rationale: "Canonicals help consolidate indexing signals across duplicate/variant URLs.",
    action: "Point canonical URLs to the preferred indexable version of each page.",
  },
  noindex_present: {
    title: "Review noindex directives",
    category: "on-page",
    priority: "medium",
    effortScore: 24,
    confidenceScore: 90,
    rationale: "Accidental noindex directives can remove valuable pages from search.",
    action: "Keep noindex only on intentionally excluded pages.",
  },
  images_missing_alt: {
    title: "Add missing image alt text",
    category: "on-page",
    priority: "low",
    effortScore: 20,
    confidenceScore: 83,
    rationale: "Alt text improves accessibility and image search relevance.",
    action: "Add descriptive alt text to content and product imagery.",
  },
  missing_schema: {
    title: "Implement schema markup",
    category: "on-page",
    priority: "medium",
    effortScore: 35,
    confidenceScore: 80,
    rationale: "Structured data improves entity clarity and eligibility for rich results.",
    action: "Add JSON-LD schema types aligned to page templates.",
  },
  thin_content: {
    title: "Expand thin pages",
    category: "on-page",
    priority: "low",
    effortScore: 42,
    confidenceScore: 76,
    rationale: "Thin pages struggle to rank for competitive intent.",
    action: "Add unique value, examples, FAQs, and supporting media where content is too light.",
  },
  orphan_page: {
    title: "Fix orphan pages via internal links",
    category: "links",
    priority: "high",
    effortScore: 35,
    confidenceScore: 92,
    rationale: "Pages without inbound internal links are hard for crawlers and users to discover.",
    action: "Add contextual links from relevant high-authority pages.",
  },
  missing_viewport: {
    title: "Add viewport meta tag",
    category: "usability",
    priority: "medium",
    effortScore: 10,
    confidenceScore: 95,
    rationale: "Missing viewport settings hurt mobile rendering and usability.",
    action: "Ensure <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> exists.",
  },
  unfriendly_url: {
    title: "Improve URL readability",
    category: "links",
    priority: "low",
    effortScore: 40,
    confidenceScore: 80,
    rationale: "Complex URLs can hurt readability, trust, and internal link hygiene.",
    action: "Prefer short descriptive slugs and avoid unnecessary parameters or symbols.",
  },
  missing_open_graph: {
    title: "Add Open Graph tags",
    category: "social",
    priority: "low",
    effortScore: 15,
    confidenceScore: 86,
    rationale: "Open Graph improves social preview quality and click-through.",
    action: "Add og:title, og:description, og:image, and og:url on core templates.",
  },
  missing_twitter_card: {
    title: "Add X/Twitter card tags",
    category: "social",
    priority: "low",
    effortScore: 14,
    confidenceScore: 84,
    rationale: "Card tags improve shared-link appearance on X.",
    action: "Implement twitter:card and supporting meta tags.",
  },
  slow_response: {
    title: "Improve slow server response times",
    category: "performance",
    priority: "medium",
    effortScore: 55,
    confidenceScore: 82,
    rationale: "Slow responses degrade UX and crawl efficiency.",
    action: "Use caching, edge delivery, and backend query optimization.",
  },
  heavy_html: {
    title: "Reduce heavy HTML payloads",
    category: "performance",
    priority: "low",
    effortScore: 35,
    confidenceScore: 74,
    rationale: "Large HTML documents increase transfer time and parsing overhead.",
    action: "Trim excess markup and defer non-critical content.",
  },
  duplicate_title: {
    title: "Resolve duplicate title tags",
    category: "on-page",
    priority: "medium",
    effortScore: 32,
    confidenceScore: 89,
    rationale: "Duplicate titles weaken keyword targeting and SERP differentiation.",
    action: "Make titles unique based on page intent and differentiators.",
  },
  duplicate_meta_description: {
    title: "Resolve duplicate meta descriptions",
    category: "on-page",
    priority: "low",
    effortScore: 30,
    confidenceScore: 82,
    rationale: "Duplicate descriptions reduce messaging relevance in SERPs.",
    action: "Write unique meta descriptions per important landing page.",
  },
};

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  trimValues: true,
  processEntities: false,
});

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function toPercent(pass: number, total: number): number {
  if (total <= 0) {
    return 0;
  }

  return Math.round((pass / total) * 100);
}

function isRedirectStatus(status: number): boolean {
  return status >= 300 && status < 400;
}

function toStatusBucket(status: number): StatusBucket {
  if (status >= 200 && status < 300) {
    return "2xx";
  }

  if (status >= 300 && status < 400) {
    return "3xx";
  }

  if (status >= 400 && status < 500) {
    return "4xx";
  }

  if (status >= 500 && status < 600) {
    return "5xx";
  }

  return "other";
}

function normalizeDomainInput(input: string): URL {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Domain is required.");
  }

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  const url = new URL(withProtocol);
  url.hash = "";
  url.search = "";
  if (!url.pathname || url.pathname === "") {
    url.pathname = "/";
  }

  return url;
}

function normalizePageInput(input: string): URL {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Page URL is required.");
  }

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  const url = new URL(withProtocol);
  url.hash = "";

  if (!url.pathname || url.pathname === "") {
    url.pathname = "/";
  }

  return url;
}

function normalizePageUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hash = "";

  if (
    (url.protocol === "https:" && url.port === "443")
    || (url.protocol === "http:" && url.port === "80")
  ) {
    url.port = "";
  }

  const normalizedPath = url.pathname.replace(/\/+$/, "") || "/";
  url.pathname = normalizedPath;

  return url.toString();
}

function normalizeAbsoluteUrl(value: string, base?: string): string | null {
  try {
    if (base) {
      return normalizePageUrl(new URL(value, base).toString());
    }

    return normalizePageUrl(new URL(value).toString());
  } catch {
    return null;
  }
}

function isInternalHost(candidateHost: string, baseHost: string): boolean {
  return candidateHost === baseHost || candidateHost.endsWith(`.${baseHost}`);
}

function looksLikeText(contentType: string): boolean {
  return /text|json|xml|html|javascript/i.test(contentType);
}

function detectTechStack(html: string, headers: Record<string, string>): string[] {
  const source = html.toLowerCase();
  const stack = new Set<string>();

  if (source.includes("wp-content") || source.includes("wordpress")) {
    stack.add("WordPress");
  }

  if (source.includes("_next/static") || source.includes("__next_data__")) {
    stack.add("Next.js");
  }

  if (source.includes("cdn.shopify.com") || source.includes("shopify.theme")) {
    stack.add("Shopify");
  }

  if (source.includes("webflow") || source.includes("w-webflow")) {
    stack.add("Webflow");
  }

  if (source.includes("wix") || source.includes("static.wixstatic.com")) {
    stack.add("Wix");
  }

  if (source.includes("squarespace")) {
    stack.add("Squarespace");
  }

  if (source.includes("gatsby") || source.includes("___gatsby")) {
    stack.add("Gatsby");
  }

  if (source.includes("nuxt") || source.includes("__nuxt")) {
    stack.add("Nuxt");
  }

  if (source.includes("tailwindcss")) {
    stack.add("Tailwind CSS");
  }

  if (headers["server"]) {
    stack.add(`Server: ${headers["server"]}`);
  }

  if (headers["x-powered-by"]) {
    stack.add(`Powered by: ${headers["x-powered-by"]}`);
  }

  if (stack.size === 0) {
    stack.add("Unknown");
  }

  return [...stack];
}

function detectAnalyticsTools(html: string): string[] {
  const source = html.toLowerCase();
  const tools = new Set<string>();

  if (
    source.includes("googletagmanager.com/gtag/js")
    || source.includes("googletagmanager.com/gtm.js")
    || source.includes("gtag(")
  ) {
    tools.add("Google Analytics");
  }

  if (source.includes("plausible.io/js/script")) {
    tools.add("Plausible");
  }

  if (source.includes("posthog")) {
    tools.add("PostHog");
  }

  if (source.includes("matomo") || source.includes("piwik")) {
    tools.add("Matomo");
  }

  if (source.includes("_vercel/insights") || source.includes("vercel-insights")) {
    tools.add("Vercel Analytics");
  }

  if (source.includes("analytics.js") || source.includes("segment")) {
    tools.add("Segment");
  }

  return [...tools];
}

function getRootSegment(pathname: string): string {
  const pieces = pathname.split("/").filter(Boolean);
  if (pieces.length === 0) {
    return "/";
  }

  return `/${pieces[0]}`;
}

function getDepthSegment(pathname: string): string {
  const depth = pathname.split("/").filter(Boolean).length;
  return String(depth);
}

function classifyPageType(url: URL): string {
  const path = url.pathname.toLowerCase();
  const segments = path.split("/").filter(Boolean);

  if (segments.length === 0) {
    return "Homepage";
  }

  const first = segments[0];

  if (["blog", "news", "insights", "articles"].includes(first)) {
    return "Blog / Editorial";
  }

  if (["product", "products", "shop", "item"].includes(first)) {
    return "Product";
  }

  if (["category", "collections", "collection", "tags"].includes(first)) {
    return "Category / Collection";
  }

  if (["docs", "documentation", "guides"].includes(first)) {
    return "Documentation";
  }

  if (["about", "company", "team", "contact"].includes(first)) {
    return "Company / Info";
  }

  if (["privacy", "terms", "legal", "cookies"].includes(first)) {
    return "Legal";
  }

  if (["pricing", "plans"].includes(first)) {
    return "Pricing";
  }

  if (/^\d{4}$/.test(first) || /\d{4}\/\d{2}/.test(path)) {
    return "Dated Content";
  }

  if (segments.length >= 3) {
    return "Deep Content";
  }

  return "General Page";
}

function gradeFromScore(score: number): string {
  if (score >= 97) return "A+";
  if (score >= 93) return "A";
  if (score >= 88) return "A-";
  if (score >= 84) return "B+";
  if (score >= 78) return "B";
  if (score >= 72) return "B-";
  if (score >= 67) return "C+";
  if (score >= 62) return "C";
  if (score >= 57) return "C-";
  if (score >= 52) return "D+";
  if (score >= 47) return "D";
  if (score >= 42) return "D-";
  return "F";
}

function scoreSummary(score: number): string {
  if (score >= 90) {
    return "Very strong coverage with minor improvements possible.";
  }

  if (score >= 75) {
    return "Good baseline with meaningful optimization headroom.";
  }

  if (score >= 60) {
    return "Mixed results. Several core areas need attention.";
  }

  if (score >= 45) {
    return "Weak performance. Prioritized remediation is recommended.";
  }

  return "Critical gaps detected. Immediate fixes should be prioritized.";
}

function emptySocialRecord(): Record<SocialPlatform, string[]> {
  return {
    facebook: [],
    x: [],
    instagram: [],
    linkedin: [],
    youtube: [],
  };
}

function createIssue(
  code: string,
  label: string,
  severity: IssueSeverity,
  category: AuditCategory,
  details: string,
): PageIssue {
  return {
    code,
    label,
    severity,
    category,
    details,
  };
}

function ensureNoDuplicateIssue(issues: PageIssue[], issue: PageIssue): void {
  if (!issues.some((existing) => existing.code === issue.code)) {
    issues.push(issue);
  }
}

function normalizeSchemaType(input: string): string {
  const normalized = input
    .replace(/^https?:\/\/schema\.org\//i, "")
    .replace(/^https?:\/\/www\.schema\.org\//i, "")
    .replace(/^schema:/i, "")
    .trim();

  if (!normalized) {
    return "Unknown";
  }

  return normalized;
}

function extractSchemaTypesFromJson(value: unknown, target: Set<string>): void {
  if (Array.isArray(value)) {
    for (const entry of value) {
      extractSchemaTypesFromJson(entry, target);
    }
    return;
  }

  if (!value || typeof value !== "object") {
    return;
  }

  const record = value as Record<string, unknown>;
  const rawType = record["@type"];

  if (typeof rawType === "string") {
    target.add(normalizeSchemaType(rawType));
  } else if (Array.isArray(rawType)) {
    for (const item of rawType) {
      if (typeof item === "string") {
        target.add(normalizeSchemaType(item));
      }
    }
  }

  for (const nested of Object.values(record)) {
    extractSchemaTypesFromJson(nested, target);
  }
}

function detectSocialPlatform(url: URL): SocialPlatform | null {
  const host = url.hostname.replace(/^www\./i, "").toLowerCase();

  if (host === "facebook.com" || host.endsWith(".facebook.com")) {
    return "facebook";
  }

  if (host === "x.com" || host.endsWith(".x.com") || host === "twitter.com" || host.endsWith(".twitter.com")) {
    return "x";
  }

  if (host === "instagram.com" || host.endsWith(".instagram.com")) {
    return "instagram";
  }

  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) {
    return "linkedin";
  }

  if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") {
    return "youtube";
  }

  return null;
}

function buildUrlPatternSignals(url: URL): {
  signals: UrlPatternSignals;
  issues: string[];
} {
  const depth = url.pathname.split("/").filter(Boolean).length;
  const length = `${url.pathname}${url.search}`.length;

  const signals: UrlPatternSignals = {
    hasQuery: Boolean(url.search),
    hasUnderscore: url.pathname.includes("_"),
    hasFileExtension: /\.[a-z0-9]{2,5}$/i.test(url.pathname),
    hasEncodedCharacters: /%[0-9A-F]{2}/i.test(url.pathname) || /[^a-zA-Z0-9\-/_]/.test(url.pathname),
    depth,
    length,
  };

  const issues: string[] = [];
  if (signals.hasQuery) issues.push("query-parameters");
  if (signals.hasUnderscore) issues.push("underscores");
  if (signals.hasFileExtension) issues.push("file-extension");
  if (signals.hasEncodedCharacters) issues.push("encoded-or-special-characters");
  if (signals.depth > 5) issues.push("deep-path");
  if (signals.length > 90) issues.push("long-url");

  return {
    signals,
    issues,
  };
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const headers = new Headers(init.headers);
  if (!headers.has("User-Agent")) {
    headers.set("User-Agent", USER_AGENT);
  }

  if (!headers.has("Accept")) {
    headers.set("Accept", "*/*");
  }

  try {
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
      headers,
      signal: controller.signal,
    });

    return response;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchWithRedirectTrace(startUrl: string, options: FetchTraceOptions = {}): Promise<FetchTraceResult> {
  let currentUrl = startUrl;
  const redirects: RedirectHop[] = [];
  const startedAt = Date.now();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const requestHeaders: Record<string, string> = {};

    if (options.userAgent) {
      requestHeaders["User-Agent"] = options.userAgent;
    }

    if (options.acceptLanguage) {
      requestHeaders["Accept-Language"] = options.acceptLanguage;
    }

    const response = await fetchWithTimeout(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: requestHeaders,
    });

    const location = response.headers.get("location");

    if (isRedirectStatus(response.status) && location) {
      const absoluteLocation = new URL(location, currentUrl).toString();
      redirects.push({
        from: currentUrl,
        to: absoluteLocation,
        status: response.status,
      });
      currentUrl = absoluteLocation;
      continue;
    }

    const headers = Object.fromEntries(response.headers.entries());
    const contentType = headers["content-type"] ?? "";
    const body = looksLikeText(contentType)
      ? await response.text()
      : "";

    return {
      finalUrl: currentUrl,
      status: response.status,
      headers,
      body,
      redirects,
      responseTimeMs: Date.now() - startedAt,
    };
  }

  throw new Error(`Too many redirects while requesting ${startUrl}`);
}

async function checkReachability(url: string): Promise<Pick<SitemapCandidate, "reachable" | "status" | "error">> {
  try {
    const result = await fetchWithRedirectTrace(url);
    return {
      reachable: result.status < 500,
      status: result.status,
    };
  } catch (error) {
    return {
      reachable: false,
      error: error instanceof Error ? error.message : "Failed to fetch",
    };
  }
}

function parseRobotsForSitemaps(robotsBody: string, robotsUrl: string): string[] {
  const urls: string[] = [];
  const lines = robotsBody.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const match = /^sitemap\s*:\s*(.+)$/i.exec(line);
    if (!match) {
      continue;
    }

    const absolute = normalizeAbsoluteUrl(match[1].trim(), robotsUrl);
    if (absolute) {
      urls.push(absolute);
    }
  }

  return urls;
}

function parseRobotsRuleGroups(robotsBody: string): RobotsRuleGroup[] {
  const groups: RobotsRuleGroup[] = [];
  let currentGroup: RobotsRuleGroup | null = null;
  let hasRuleInCurrentGroup = false;

  const lines = robotsBody.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s*#.*$/, "").trim();
    if (!line) {
      continue;
    }

    const separatorIndex = line.indexOf(":");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim().toLowerCase();
    const value = line.slice(separatorIndex + 1).trim();

    if (!value) {
      continue;
    }

    if (key === "user-agent") {
      if (!currentGroup || hasRuleInCurrentGroup) {
        if (currentGroup) {
          groups.push(currentGroup);
        }

        currentGroup = {
          agents: [],
          allow: [],
          disallow: [],
        };
        hasRuleInCurrentGroup = false;
      }

      currentGroup.agents.push(value.toLowerCase());
      continue;
    }

    if (!currentGroup) {
      continue;
    }

    if (key === "allow") {
      currentGroup.allow.push(value);
      hasRuleInCurrentGroup = true;
      continue;
    }

    if (key === "disallow") {
      currentGroup.disallow.push(value);
      hasRuleInCurrentGroup = true;
    }
  }

  if (currentGroup) {
    groups.push(currentGroup);
  }

  return groups.filter((group) => group.agents.length > 0);
}

function robotsRuleMatchesPath(pathWithSearch: string, rawRule: string): boolean {
  const rule = rawRule.trim();
  if (!rule) {
    return false;
  }

  let pattern = rule.startsWith("/") ? rule : `/${rule}`;
  const anchored = pattern.endsWith("$");
  if (anchored) {
    pattern = pattern.slice(0, -1);
  }

  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");

  const regex = new RegExp(`^${escaped}${anchored ? "$" : ""}`);
  return regex.test(pathWithSearch);
}

function evaluateRobotsForUserAgent(robotsBody: string, pageUrl: URL, userAgent: string): {
  blocked: boolean;
  matchedRule?: string;
} {
  const groups = parseRobotsRuleGroups(robotsBody);
  if (groups.length === 0) {
    return {
      blocked: false,
    };
  }

  const ua = userAgent.toLowerCase();
  const matchingGroups: RobotsRuleGroup[] = [];
  let bestAgentScore = -1;

  for (const group of groups) {
    for (const agent of group.agents) {
      const normalizedAgent = agent.trim().toLowerCase();
      if (!normalizedAgent) {
        continue;
      }

      const isMatch = normalizedAgent === "*" || ua.includes(normalizedAgent);
      if (!isMatch) {
        continue;
      }

      const score = normalizedAgent === "*" ? 0 : normalizedAgent.length;
      if (score > bestAgentScore) {
        bestAgentScore = score;
        matchingGroups.length = 0;
        matchingGroups.push(group);
      } else if (score === bestAgentScore) {
        matchingGroups.push(group);
      }
    }
  }

  if (matchingGroups.length === 0) {
    return {
      blocked: false,
    };
  }

  const pathWithSearch = `${pageUrl.pathname}${pageUrl.search}`;
  let longestAllow = -1;
  let longestDisallow = -1;
  let longestAllowRule = "";
  let longestDisallowRule = "";

  for (const group of matchingGroups) {
    for (const rule of group.allow) {
      if (!rule || !robotsRuleMatchesPath(pathWithSearch, rule)) {
        continue;
      }

      if (rule.length > longestAllow) {
        longestAllow = rule.length;
        longestAllowRule = rule;
      }
    }

    for (const rule of group.disallow) {
      if (!rule || !robotsRuleMatchesPath(pathWithSearch, rule)) {
        continue;
      }

      if (rule.length > longestDisallow) {
        longestDisallow = rule.length;
        longestDisallowRule = rule;
      }
    }
  }

  const blocked = longestDisallow > longestAllow;
  if (blocked) {
    return {
      blocked: true,
      matchedRule: `Disallow: ${longestDisallowRule}`,
    };
  }

  if (longestAllow >= 0) {
    return {
      blocked: false,
      matchedRule: `Allow: ${longestAllowRule}`,
    };
  }

  return {
    blocked: false,
  };
}

function addSitemapCandidate(
  target: Map<string, SitemapCandidate>,
  url: string,
  source: SitemapSource,
): void {
  const normalized = normalizeAbsoluteUrl(url);
  if (!normalized) {
    return;
  }

  const existing = target.get(normalized);
  if (!existing) {
    target.set(normalized, {
      url: normalized,
      source,
      reachable: false,
    });
    return;
  }

  if (existing.source === "common-path" && source === "robots") {
    existing.source = "robots";
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const results = new Array<R>(items.length);
  const workers: Promise<void>[] = [];
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;

      if (currentIndex >= items.length) {
        return;
      }

      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  for (let index = 0; index < workerCount; index += 1) {
    workers.push(worker());
  }

  await Promise.all(workers);
  return results;
}

async function discoverSitemapCandidates(
  siteUrl: URL,
  robotsBody: string,
): Promise<SitemapCandidate[]> {
  const candidates = new Map<string, SitemapCandidate>();
  const commonPaths = [
    "/sitemap.xml",
    "/sitemap_index.xml",
    "/sitemap-index.xml",
    "/wp-sitemap.xml",
    "/sitemap/sitemap-index.xml",
  ];

  for (const path of commonPaths) {
    addSitemapCandidate(candidates, new URL(path, siteUrl.origin).toString(), "common-path");
  }

  const robotsSitemaps = parseRobotsForSitemaps(robotsBody, `${siteUrl.origin}/robots.txt`);
  for (const sitemap of robotsSitemaps) {
    addSitemapCandidate(candidates, sitemap, "robots");
  }

  const list = [...candidates.values()];

  const hydrated = await mapWithConcurrency(list, 4, async (candidate) => {
    const check = await checkReachability(candidate.url);
    return {
      ...candidate,
      ...check,
    };
  });

  hydrated.sort((a, b) => {
    if (a.reachable !== b.reachable) {
      return a.reachable ? -1 : 1;
    }

    if (a.source !== b.source) {
      return a.source === "robots" ? -1 : 1;
    }

    return a.url.localeCompare(b.url);
  });

  return hydrated;
}

function parseSitemapXml(xml: string): ParsedSitemap {
  try {
    const parsed = xmlParser.parse(xml) as {
      urlset?: {
        url?: Array<{ loc?: string }> | { loc?: string };
      };
      sitemapindex?: {
        sitemap?: Array<{ loc?: string }> | { loc?: string };
      };
    };

    const urlNodes = toArray(parsed.urlset?.url);
    const sitemapNodes = toArray(parsed.sitemapindex?.sitemap);

    const urls = urlNodes
      .map((node) => (typeof node.loc === "string" ? node.loc.trim() : ""))
      .filter(Boolean);

    const nestedSitemaps = sitemapNodes
      .map((node) => (typeof node.loc === "string" ? node.loc.trim() : ""))
      .filter(Boolean);

    if (urls.length > 0 || nestedSitemaps.length > 0) {
      return {
        urls,
        nestedSitemaps,
      };
    }
  } catch {
    // fall through to regex fallback
  }

  const locMatches = [...xml.matchAll(/<loc>(.*?)<\/loc>/gi)].map((match) => match[1]?.trim() ?? "");
  const cleanLocs = locMatches.filter(Boolean);

  const nestedSitemaps = cleanLocs.filter((loc) => /sitemap|\.xml($|\?)/i.test(loc));
  const urls = cleanLocs.filter((loc) => !nestedSitemaps.includes(loc));

  return {
    urls,
    nestedSitemaps,
  };
}

function buildPageIssues(page: PageAudit): PageIssue[] {
  const issues: PageIssue[] = [];

  if (page.error) {
    issues.push(
      createIssue(
        "crawl_failure",
        "Page Crawl Failed",
        "critical",
        "performance",
        page.error,
      ),
    );
    return issues;
  }

  if (page.status >= 500) {
    issues.push(
      createIssue(
        "server_error",
        "Server Error",
        "critical",
        "performance",
        `Page returned ${page.status}`,
      ),
    );
  } else if (page.status >= 400) {
    issues.push(
      createIssue(
        "client_error",
        "Client Error",
        "high",
        "links",
        `Page returned ${page.status}`,
      ),
    );
  }

  if (page.redirects.length > 2) {
    issues.push(
      createIssue(
        "long_redirect_chain",
        "Long Redirect Chain",
        "medium",
        "performance",
        `Page has ${page.redirects.length} redirects before final URL`,
      ),
    );
  }

  if (!page.title) {
    issues.push(
      createIssue(
        "missing_title",
        "Missing Title Tag",
        "high",
        "on-page",
        "No <title> tag found",
      ),
    );
  } else if (page.titleLength < 20 || page.titleLength > 65) {
    issues.push(
      createIssue(
        "title_length",
        "Title Length Out of Range",
        "medium",
        "on-page",
        `Title length is ${page.titleLength} characters`,
      ),
    );
  }

  if (!page.metaDescription) {
    issues.push(
      createIssue(
        "missing_meta_description",
        "Missing Meta Description",
        "medium",
        "on-page",
        "No meta description found",
      ),
    );
  } else if (page.metaDescriptionLength < 70 || page.metaDescriptionLength > 160) {
    issues.push(
      createIssue(
        "meta_description_length",
        "Meta Description Length Out of Range",
        "low",
        "on-page",
        `Meta description length is ${page.metaDescriptionLength} characters`,
      ),
    );
  }

  if (page.headingCounts.h1 === 0) {
    issues.push(
      createIssue(
        "missing_h1",
        "Missing H1",
        "high",
        "on-page",
        "No H1 heading found",
      ),
    );
  }

  if (page.headingCounts.h1 > 1) {
    issues.push(
      createIssue(
        "multiple_h1",
        "Multiple H1 Tags",
        "medium",
        "on-page",
        `Found ${page.headingCounts.h1} H1 tags`,
      ),
    );
  }

  if (!page.canonical) {
    issues.push(
      createIssue(
        "missing_canonical",
        "Missing Canonical",
        "medium",
        "on-page",
        "No canonical link tag found",
      ),
    );
  }

  if (page.noindex) {
    issues.push(
      createIssue(
        "noindex_present",
        "Noindex Directive Present",
        "medium",
        "on-page",
        "Meta robots or header contains noindex",
      ),
    );
  }

  if (page.imagesMissingAlt > 0) {
    issues.push(
      createIssue(
        "images_missing_alt",
        "Images Missing Alt Text",
        "low",
        "on-page",
        `${page.imagesMissingAlt} images are missing alt text`,
      ),
    );
  }

  if (!page.hasSchema) {
    issues.push(
      createIssue(
        "missing_schema",
        "Schema Not Detected",
        "low",
        "on-page",
        "No JSON-LD or Microdata schema detected",
      ),
    );
  }

  if (page.wordCount > 0 && page.wordCount < 120 && page.pageType !== "Homepage") {
    issues.push(
      createIssue(
        "thin_content",
        "Thin Content",
        "low",
        "on-page",
        `Estimated word count is ${page.wordCount}`,
      ),
    );
  }

  if (!page.hasViewport) {
    issues.push(
      createIssue(
        "missing_viewport",
        "Missing Viewport Meta",
        "medium",
        "usability",
        "Viewport meta tag not found",
      ),
    );
  }

  if (page.urlPatternIssues.length > 0) {
    issues.push(
      createIssue(
        "unfriendly_url",
        "Unfriendly URL Pattern",
        "low",
        "links",
        `URL pattern flags: ${page.urlPatternIssues.join(", ")}`,
      ),
    );
  }

  if (!page.hasOpenGraph) {
    issues.push(
      createIssue(
        "missing_open_graph",
        "Open Graph Tags Missing",
        "low",
        "social",
        "No Open Graph meta tags found",
      ),
    );
  }

  if (!page.hasTwitterCard) {
    issues.push(
      createIssue(
        "missing_twitter_card",
        "X/Twitter Card Missing",
        "low",
        "social",
        "No twitter:card meta tag found",
      ),
    );
  }

  if (page.responseTimeMs > 1_500) {
    issues.push(
      createIssue(
        "slow_response",
        "Slow Server Response",
        "medium",
        "performance",
        `Page response time is ${page.responseTimeMs}ms`,
      ),
    );
  }

  if (page.htmlSizeBytes > 220_000) {
    issues.push(
      createIssue(
        "heavy_html",
        "Heavy HTML Payload",
        "low",
        "performance",
        `HTML payload is ${(page.htmlSizeBytes / 1024).toFixed(1)}KB`,
      ),
    );
  }

  return issues;
}

async function auditPage(url: string, baseHost: string): Promise<PageAudit> {
  const normalized = normalizePageUrl(url);

  try {
    const trace = await fetchWithRedirectTrace(normalized);
    const finalUrl = normalizePageUrl(trace.finalUrl);

    const fallbackUrlSignals = buildUrlPatternSignals(new URL(finalUrl));

    const baseline: PageAudit = {
      url: normalized,
      finalUrl,
      status: trace.status,
      statusBucket: toStatusBucket(trace.status),
      pageType: classifyPageType(new URL(finalUrl)),
      redirects: trace.redirects,
      responseTimeMs: trace.responseTimeMs,
      isCompressed: Boolean(trace.headers["content-encoding"]),
      title: "",
      titleLength: 0,
      metaDescription: "",
      metaDescriptionLength: 0,
      canonical: "",
      robotsMeta: "",
      noindex: false,
      headingCounts: {
        h1: 0,
        h2: 0,
        h3: 0,
        h4: 0,
        h5: 0,
        h6: 0,
      },
      internalLinks: 0,
      externalLinks: 0,
      externalFollowLinks: 0,
      externalNofollowLinks: 0,
      images: 0,
      imagesMissingAlt: 0,
      schemaBlocks: 0,
      hasSchema: false,
      schemaTypes: [],
      hasLocalBusinessSchema: false,
      hreflangLinks: 0,
      wordCount: 0,
      htmlSizeBytes: Buffer.byteLength(trace.body, "utf8"),
      renderedTextRatio: 0,
      hasViewport: false,
      hasOpenGraph: false,
      hasTwitterCard: false,
      hasFacebookPixel: false,
      analyticsTools: [],
      socialLinks: emptySocialRecord(),
      urlPatternSignals: fallbackUrlSignals.signals,
      urlPatternIssues: fallbackUrlSignals.issues,
      outgoingInternalUrls: [],
      issues: [],
    };

    const contentType = trace.headers["content-type"] ?? "";
    const isHtml = contentType.includes("text/html")
      || trace.body.trim().startsWith("<!DOCTYPE html")
      || trace.body.includes("<html");

    if (!isHtml || !trace.body) {
      baseline.issues = buildPageIssues(baseline);
      return baseline;
    }

    const $ = load(trace.body);

    const title = $("title").first().text().trim();
    const metaDescription = $("meta[name='description']").attr("content")?.trim() ?? "";
    const robotsMeta = [
      $("meta[name='robots']").attr("content")?.trim(),
      $("meta[name='googlebot']").attr("content")?.trim(),
    ]
      .filter(Boolean)
      .join(", ");

    const canonicalRaw = $("link[rel='canonical']").attr("href")?.trim() ?? "";
    const canonical = canonicalRaw ? normalizeAbsoluteUrl(canonicalRaw, finalUrl) ?? canonicalRaw : "";

    const headingCounts = {
      h1: $("h1").length,
      h2: $("h2").length,
      h3: $("h3").length,
      h4: $("h4").length,
      h5: $("h5").length,
      h6: $("h6").length,
    };

    const outgoingInternalUrlsSet = new Set<string>();
    let externalLinks = 0;
    let externalFollowLinks = 0;
    let externalNofollowLinks = 0;

    const socialLinkSets: Record<SocialPlatform, Set<string>> = {
      facebook: new Set<string>(),
      x: new Set<string>(),
      instagram: new Set<string>(),
      linkedin: new Set<string>(),
      youtube: new Set<string>(),
    };

    $("a[href]").each((_, element) => {
      const href = $(element).attr("href")?.trim();
      if (!href) {
        return;
      }

      if (
        href.startsWith("#")
        || href.startsWith("mailto:")
        || href.startsWith("tel:")
        || href.startsWith("javascript:")
      ) {
        return;
      }

      const absolute = normalizeAbsoluteUrl(href, finalUrl);
      if (!absolute) {
        return;
      }

      const parsed = new URL(absolute);
      if (isInternalHost(parsed.hostname, baseHost)) {
        outgoingInternalUrlsSet.add(absolute);
      } else {
        externalLinks += 1;
        const rel = ($(element).attr("rel") ?? "").toLowerCase();
        if (rel.split(/\s+/).includes("nofollow")) {
          externalNofollowLinks += 1;
        } else {
          externalFollowLinks += 1;
        }
      }

      const platform = detectSocialPlatform(parsed);
      if (platform) {
        socialLinkSets[platform].add(absolute);
      }
    });

    let imagesMissingAlt = 0;
    const images = $("img").length;

    $("img").each((_, element) => {
      const alt = $(element).attr("alt");
      if (!alt || !alt.trim()) {
        imagesMissingAlt += 1;
      }
    });

    const schemaTypes = new Set<string>();

    $("script[type='application/ld+json']").each((_, element) => {
      const payload = $(element).contents().text().trim();
      if (!payload) {
        return;
      }

      try {
        const parsedPayload = JSON.parse(payload) as unknown;
        extractSchemaTypesFromJson(parsedPayload, schemaTypes);
      } catch {
        // invalid JSON-LD; ignore
      }
    });

    $("[itemscope][itemtype]").each((_, element) => {
      const itemType = $(element).attr("itemtype")?.trim();
      if (!itemType) {
        return;
      }

      const normalizedType = normalizeSchemaType(itemType.split("/").pop() ?? itemType);
      schemaTypes.add(normalizedType);
    });

    const schemaTypesList = [...schemaTypes].sort((a, b) => a.localeCompare(b));
    const schemaBlocks = $("script[type='application/ld+json']").length + $("[itemscope]").length;
    const hreflangLinks = $("link[rel='alternate'][hreflang]").length;

    const bodyText = $("body").text().replace(/\s+/g, " ").trim();
    const wordCount = bodyText ? bodyText.split(" ").length : 0;

    const bodyTextBytes = Buffer.byteLength(bodyText, "utf8");
    const htmlSizeBytes = Buffer.byteLength(trace.body, "utf8");
    const renderedTextRatio = htmlSizeBytes > 0
      ? Number((bodyTextBytes / htmlSizeBytes).toFixed(3))
      : 0;

    const noindexHeader = trace.headers["x-robots-tag"]?.toLowerCase().includes("noindex") ?? false;
    const noindexMeta = robotsMeta.toLowerCase().includes("noindex");

    const hasViewport = $("meta[name='viewport']").length > 0;
    const hasOpenGraph = $("meta[property^='og:']").length > 0;
    const hasTwitterCard = $("meta[name='twitter:card'],meta[property='twitter:card']").length > 0;
    const hasFacebookPixel = trace.body.toLowerCase().includes("fbq(")
      || trace.body.toLowerCase().includes("connect.facebook.net/en_us/fbevents.js");

    const analyticsTools = detectAnalyticsTools(trace.body);

    const urlSignals = buildUrlPatternSignals(new URL(finalUrl));

    const page: PageAudit = {
      ...baseline,
      title,
      titleLength: title.length,
      metaDescription,
      metaDescriptionLength: metaDescription.length,
      canonical,
      robotsMeta,
      noindex: noindexHeader || noindexMeta,
      headingCounts,
      internalLinks: outgoingInternalUrlsSet.size,
      externalLinks,
      externalFollowLinks,
      externalNofollowLinks,
      images,
      imagesMissingAlt,
      schemaBlocks,
      hasSchema: schemaTypesList.length > 0,
      schemaTypes: schemaTypesList,
      hasLocalBusinessSchema: schemaTypesList.some((schemaType) => /localbusiness/i.test(schemaType)),
      hreflangLinks,
      wordCount,
      htmlSizeBytes,
      renderedTextRatio,
      hasViewport,
      hasOpenGraph,
      hasTwitterCard,
      hasFacebookPixel,
      analyticsTools,
      socialLinks: {
        facebook: [...socialLinkSets.facebook],
        x: [...socialLinkSets.x],
        instagram: [...socialLinkSets.instagram],
        linkedin: [...socialLinkSets.linkedin],
        youtube: [...socialLinkSets.youtube],
      },
      urlPatternSignals: urlSignals.signals,
      urlPatternIssues: urlSignals.issues,
      outgoingInternalUrls: [...outgoingInternalUrlsSet].slice(0, MAX_OUTGOING_INTERNAL_LINKS),
      issues: [],
    };

    page.issues = buildPageIssues(page);
    return page;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown crawl error";

    const fallbackUrlSignals = buildUrlPatternSignals(new URL(normalized));

    return {
      url: normalized,
      finalUrl: normalized,
      status: 0,
      statusBucket: "other",
      pageType: classifyPageType(new URL(normalized)),
      redirects: [],
      responseTimeMs: 0,
      isCompressed: false,
      title: "",
      titleLength: 0,
      metaDescription: "",
      metaDescriptionLength: 0,
      canonical: "",
      robotsMeta: "",
      noindex: false,
      headingCounts: {
        h1: 0,
        h2: 0,
        h3: 0,
        h4: 0,
        h5: 0,
        h6: 0,
      },
      internalLinks: 0,
      externalLinks: 0,
      externalFollowLinks: 0,
      externalNofollowLinks: 0,
      images: 0,
      imagesMissingAlt: 0,
      schemaBlocks: 0,
      hasSchema: false,
      schemaTypes: [],
      hasLocalBusinessSchema: false,
      hreflangLinks: 0,
      wordCount: 0,
      htmlSizeBytes: 0,
      renderedTextRatio: 0,
      hasViewport: false,
      hasOpenGraph: false,
      hasTwitterCard: false,
      hasFacebookPixel: false,
      analyticsTools: [],
      socialLinks: emptySocialRecord(),
      urlPatternSignals: fallbackUrlSignals.signals,
      urlPatternIssues: fallbackUrlSignals.issues,
      outgoingInternalUrls: [],
      error: message,
      issues: [
        createIssue(
          "crawl_failure",
          "Page Crawl Failed",
          "critical",
          "performance",
          message,
        ),
      ],
    };
  }
}

function addDuplicateMetadataIssues(pages: PageAudit[]): void {
  const titleGroups = new Map<string, PageAudit[]>();
  const metaGroups = new Map<string, PageAudit[]>();

  for (const page of pages) {
    if (page.titleLength > 0) {
      const titleKey = page.title.trim().toLowerCase();
      const titleBucket = titleGroups.get(titleKey) ?? [];
      titleBucket.push(page);
      titleGroups.set(titleKey, titleBucket);
    }

    if (page.metaDescriptionLength > 0) {
      const metaKey = page.metaDescription.trim().toLowerCase();
      const metaBucket = metaGroups.get(metaKey) ?? [];
      metaBucket.push(page);
      metaGroups.set(metaKey, metaBucket);
    }
  }

  for (const group of titleGroups.values()) {
    if (group.length <= 1) {
      continue;
    }

    for (const page of group) {
      ensureNoDuplicateIssue(
        page.issues,
        createIssue(
          "duplicate_title",
          "Duplicate Title Tag",
          "medium",
          "on-page",
          `Title appears on ${group.length} pages`,
        ),
      );
    }
  }

  for (const group of metaGroups.values()) {
    if (group.length <= 1) {
      continue;
    }

    for (const page of group) {
      ensureNoDuplicateIssue(
        page.issues,
        createIssue(
          "duplicate_meta_description",
          "Duplicate Meta Description",
          "low",
          "on-page",
          `Meta description appears on ${group.length} pages`,
        ),
      );
    }
  }
}

function aggregateIssues(pages: PageAudit[]): AggregatedIssues {
  const issueMap = new Map<string, IssueAggregate>();
  const severityBreakdown: Record<IssueSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };

  const issueExamples: Record<string, string[]> = {};

  for (const page of pages) {
    for (const issue of page.issues) {
      severityBreakdown[issue.severity] += 1;

      const existing = issueMap.get(issue.code);
      if (existing) {
        existing.count += 1;
      } else {
        issueMap.set(issue.code, {
          code: issue.code,
          label: issue.label,
          severity: issue.severity,
          category: issue.category,
          count: 1,
        });
      }

      const examples = issueExamples[issue.code] ?? [];
      if (examples.length < ISSUE_EXAMPLE_LIMIT && !examples.includes(page.finalUrl)) {
        examples.push(page.finalUrl);
        issueExamples[issue.code] = examples;
      }
    }
  }

  const issueBreakdown = [...issueMap.values()].sort((a, b) => b.count - a.count);

  return {
    issueBreakdown,
    severityBreakdown,
    issueExamples,
  };
}

function buildPassRates(pages: PageAudit[]): PassRate[] {
  const htmlLike = pages.filter((page) => page.status >= 200 && page.status < 400);
  const total = htmlLike.length || 1;

  const checks = [
    {
      label: "Title tag in range",
      pass: htmlLike.filter((page) => page.titleLength >= 20 && page.titleLength <= 65).length,
    },
    {
      label: "Meta description in range",
      pass: htmlLike.filter((page) => page.metaDescriptionLength >= 70 && page.metaDescriptionLength <= 160).length,
    },
    {
      label: "Single H1 heading",
      pass: htmlLike.filter((page) => page.headingCounts.h1 === 1).length,
    },
    {
      label: "Canonical present",
      pass: htmlLike.filter((page) => Boolean(page.canonical)).length,
    },
    {
      label: "Viewport configured",
      pass: htmlLike.filter((page) => page.hasViewport).length,
    },
    {
      label: "Schema detected",
      pass: htmlLike.filter((page) => page.hasSchema).length,
    },
    {
      label: "Open Graph enabled",
      pass: htmlLike.filter((page) => page.hasOpenGraph).length,
    },
    {
      label: "No thin content",
      pass: htmlLike.filter((page) => page.pageType === "Homepage" || page.wordCount >= 120).length,
    },
  ];

  return checks.map((check) => ({
    label: check.label,
    pass: check.pass,
    total,
    percentage: toPercent(check.pass, total),
  }));
}

function calculateHealthScore(pages: PageAudit[]): number {
  const weights: Record<IssueSeverity, number> = {
    critical: 12,
    high: 7,
    medium: 3,
    low: 1,
  };

  let penalty = 0;
  for (const page of pages) {
    for (const issue of page.issues) {
      penalty += weights[issue.severity];
    }
  }

  const baseline = Math.max(1, pages.length * 13);
  const ratio = penalty / baseline;
  return clampScore(100 - Math.min(100, ratio * 100));
}

async function collectUrlsFromSitemaps(
  siteUrl: URL,
  inputSitemaps: string[],
): Promise<{
  discoveredUrls: string[];
  processedSitemaps: string[];
  failedSitemaps: SitemapCandidate[];
  crawlLimitReached: boolean;
}> {
  const processedSitemaps: string[] = [];
  const failedSitemaps: SitemapCandidate[] = [];

  const queue = inputSitemaps
    .map((sitemap) => normalizeAbsoluteUrl(sitemap, siteUrl.origin))
    .filter((sitemap): sitemap is string => Boolean(sitemap));

  const discoveredUrls = new Set<string>();
  const visitedSitemaps = new Set<string>();
  let crawlLimitReached = false;

  while (queue.length > 0) {
    if (visitedSitemaps.size >= MAX_SITEMAPS_TO_PROCESS) {
      break;
    }

    if (discoveredUrls.size >= MAX_URLS_TO_AUDIT) {
      crawlLimitReached = true;
      break;
    }

    const current = queue.shift();
    if (!current) {
      continue;
    }

    const normalizedCurrent = normalizePageUrl(current);
    if (visitedSitemaps.has(normalizedCurrent)) {
      continue;
    }

    visitedSitemaps.add(normalizedCurrent);

    try {
      const trace = await fetchWithRedirectTrace(normalizedCurrent);
      if (trace.status >= 400 || !trace.body) {
        failedSitemaps.push({
          url: normalizedCurrent,
          source: "user-provided",
          reachable: false,
          status: trace.status,
          error: `HTTP ${trace.status}`,
        });
        continue;
      }

      const parsed = parseSitemapXml(trace.body);
      processedSitemaps.push(normalizedCurrent);

      for (const nested of parsed.nestedSitemaps) {
        const nestedAbsolute = normalizeAbsoluteUrl(nested, normalizedCurrent);
        if (!nestedAbsolute || visitedSitemaps.has(nestedAbsolute)) {
          continue;
        }

        queue.push(nestedAbsolute);
      }

      for (const candidateUrl of parsed.urls) {
        const absolute = normalizeAbsoluteUrl(candidateUrl, normalizedCurrent);
        if (!absolute) {
          continue;
        }

        const parsedUrl = new URL(absolute);
        if (!isInternalHost(parsedUrl.hostname, siteUrl.hostname)) {
          continue;
        }

        discoveredUrls.add(absolute);

        if (discoveredUrls.size >= MAX_URLS_TO_AUDIT) {
          crawlLimitReached = true;
          break;
        }
      }
    } catch (error) {
      failedSitemaps.push({
        url: normalizedCurrent,
        source: "user-provided",
        reachable: false,
        error: error instanceof Error ? error.message : "Failed to parse sitemap",
      });
    }
  }

  return {
    discoveredUrls: [...discoveredUrls],
    processedSitemaps,
    failedSitemaps,
    crawlLimitReached,
  };
}

function buildDistributionMaps(pages: PageAudit[]): {
  statusDistribution: Record<StatusBucket, number>;
  pageTypeDistribution: Record<string, number>;
  folderDistribution: SegmentNode[];
  depthDistribution: SegmentNode[];
} {
  const statusDistribution: Record<StatusBucket, number> = {
    "2xx": 0,
    "3xx": 0,
    "4xx": 0,
    "5xx": 0,
    other: 0,
  };

  const pageTypeDistribution = new Map<string, number>();
  const folderDistribution = new Map<string, number>();
  const depthDistribution = new Map<string, number>();

  for (const page of pages) {
    statusDistribution[page.statusBucket] += 1;

    pageTypeDistribution.set(page.pageType, (pageTypeDistribution.get(page.pageType) ?? 0) + 1);

    const parsed = new URL(page.finalUrl);
    const rootSegment = getRootSegment(parsed.pathname);
    folderDistribution.set(rootSegment, (folderDistribution.get(rootSegment) ?? 0) + 1);

    const depthSegment = getDepthSegment(parsed.pathname);
    depthDistribution.set(depthSegment, (depthDistribution.get(depthSegment) ?? 0) + 1);
  }

  const sortedFolders = [...folderDistribution.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([segment, count]) => ({ segment, count }));

  const sortedDepth = [...depthDistribution.entries()]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([segment, count]) => ({ segment, count }));

  return {
    statusDistribution,
    pageTypeDistribution: Object.fromEntries(pageTypeDistribution),
    folderDistribution: sortedFolders,
    depthDistribution: sortedDepth,
  };
}

function buildSchemaTypeDistribution(pages: PageAudit[]): SegmentNode[] {
  const distribution = new Map<string, number>();

  for (const page of pages) {
    for (const schemaType of new Set(page.schemaTypes)) {
      distribution.set(schemaType, (distribution.get(schemaType) ?? 0) + 1);
    }
  }

  return [...distribution.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([segment, count]) => ({ segment, count }));
}

function addOrphanIssues(pages: PageAudit[], siteUrl: URL): number {
  const normalizedSiteHomepage = normalizePageUrl(`${siteUrl.origin}/`);
  const auditedUrls = new Set<string>(pages.map((page) => normalizePageUrl(page.finalUrl)));
  const inboundCount = new Map<string, number>();

  for (const pageUrl of auditedUrls) {
    inboundCount.set(pageUrl, 0);
  }

  for (const page of pages) {
    const sourceUrl = normalizePageUrl(page.finalUrl);

    for (const outgoing of page.outgoingInternalUrls) {
      const normalizedTarget = normalizePageUrl(outgoing);

      if (!auditedUrls.has(normalizedTarget)) {
        continue;
      }

      if (normalizedTarget === sourceUrl) {
        continue;
      }

      inboundCount.set(normalizedTarget, (inboundCount.get(normalizedTarget) ?? 0) + 1);
    }
  }

  let orphanPages = 0;

  for (const page of pages) {
    const normalized = normalizePageUrl(page.finalUrl);
    if (normalized === normalizedSiteHomepage) {
      continue;
    }

    if (page.status >= 400) {
      continue;
    }

    if ((inboundCount.get(normalized) ?? 0) === 0) {
      orphanPages += 1;
      ensureNoDuplicateIssue(
        page.issues,
        createIssue(
          "orphan_page",
          "Likely Orphan Page",
          "medium",
          "links",
          "No internal links pointing to this URL were found in the audited set",
        ),
      );
    }
  }

  return orphanPages;
}

function buildSocialSummary(pages: PageAudit[]): SocialSummary {
  const profileSets: Record<SocialPlatform, Set<string>> = {
    facebook: new Set<string>(),
    x: new Set<string>(),
    instagram: new Set<string>(),
    linkedin: new Set<string>(),
    youtube: new Set<string>(),
  };

  let openGraphPages = 0;
  let twitterCardPages = 0;
  let facebookPixelPages = 0;

  for (const page of pages) {
    if (page.hasOpenGraph) openGraphPages += 1;
    if (page.hasTwitterCard) twitterCardPages += 1;
    if (page.hasFacebookPixel) facebookPixelPages += 1;

    for (const platform of SOCIAL_PLATFORMS) {
      for (const link of page.socialLinks[platform]) {
        profileSets[platform].add(link);
      }
    }
  }

  const profiles = emptySocialRecord();
  const profileCounts = {
    facebook: 0,
    x: 0,
    instagram: 0,
    linkedin: 0,
    youtube: 0,
  };

  for (const platform of SOCIAL_PLATFORMS) {
    const urls = [...profileSets[platform]].sort((a, b) => a.localeCompare(b));
    profiles[platform] = urls;
    profileCounts[platform] = urls.length;
  }

  return {
    profileCounts,
    profiles,
    openGraphPages,
    twitterCardPages,
    facebookPixelPages,
  };
}

function buildLinkSummary(pages: PageAudit[]): LinkSummary {
  let totalLinks = 0;
  let internalLinks = 0;
  let externalLinks = 0;
  let externalFollowLinks = 0;
  let externalNofollowLinks = 0;
  let pagesWithNoInternalOutlinks = 0;
  let pagesWithNoExternalLinks = 0;
  let pagesWithUnfriendlyUrls = 0;

  for (const page of pages) {
    totalLinks += page.internalLinks + page.externalLinks;
    internalLinks += page.internalLinks;
    externalLinks += page.externalLinks;
    externalFollowLinks += page.externalFollowLinks;
    externalNofollowLinks += page.externalNofollowLinks;

    if (page.internalLinks === 0) {
      pagesWithNoInternalOutlinks += 1;
    }

    if (page.externalLinks === 0) {
      pagesWithNoExternalLinks += 1;
    }

    if (page.urlPatternIssues.length > 0) {
      pagesWithUnfriendlyUrls += 1;
    }
  }

  return {
    totalLinks,
    internalLinks,
    externalLinks,
    externalFollowLinks,
    externalNofollowLinks,
    pagesWithNoInternalOutlinks,
    pagesWithNoExternalLinks,
    pagesWithUnfriendlyUrls,
  };
}

function buildContentSummary(pages: PageAudit[]): ContentSummary {
  const wordCounts = pages
    .map((page) => page.wordCount)
    .filter((value) => value > 0)
    .sort((a, b) => a - b);

  const averageWordCount = wordCounts.length > 0
    ? Math.round(wordCounts.reduce((sum, value) => sum + value, 0) / wordCounts.length)
    : 0;

  const medianWordCount = wordCounts.length > 0
    ? wordCounts[Math.floor(wordCounts.length / 2)]
    : 0;

  return {
    averageWordCount,
    medianWordCount,
    pagesWithThinContent: pages.filter((page) => page.pageType !== "Homepage" && page.wordCount > 0 && page.wordCount < 120).length,
    pagesWithNoTitle: pages.filter((page) => page.titleLength === 0).length,
    pagesWithNoMetaDescription: pages.filter((page) => page.metaDescriptionLength === 0).length,
    pagesWithMissingH1: pages.filter((page) => page.headingCounts.h1 === 0).length,
  };
}

function buildPerformanceSummary(pages: PageAudit[]): PerformanceSummary {
  const totalPages = pages.length || 1;

  const totalResponse = pages.reduce((sum, page) => sum + page.responseTimeMs, 0);
  const totalRedirects = pages.reduce((sum, page) => sum + page.redirects.length, 0);
  const totalHtmlBytes = pages.reduce((sum, page) => sum + page.htmlSizeBytes, 0);

  return {
    averageResponseTimeMs: Math.round(totalResponse / totalPages),
    averageRedirectHops: Number((totalRedirects / totalPages).toFixed(2)),
    averageHtmlKb: Number((totalHtmlBytes / totalPages / 1024).toFixed(1)),
    pagesOver200Kb: pages.filter((page) => page.htmlSizeBytes > 200 * 1024).length,
    pagesOver500Kb: pages.filter((page) => page.htmlSizeBytes > 500 * 1024).length,
  };
}

function buildPageTypeIssueSummary(pages: PageAudit[]): PageTypeIssueSummary[] {
  const map = new Map<string, { pages: number; totalIssues: number; criticalIssues: number }>();

  for (const page of pages) {
    const current = map.get(page.pageType) ?? { pages: 0, totalIssues: 0, criticalIssues: 0 };
    current.pages += 1;
    current.totalIssues += page.issues.length;
    current.criticalIssues += page.issues.filter((issue) => issue.severity === "critical").length;
    map.set(page.pageType, current);
  }

  return [...map.entries()]
    .map(([pageType, value]) => ({
      pageType,
      pages: value.pages,
      totalIssues: value.totalIssues,
      averageIssuesPerPage: Number((value.totalIssues / value.pages).toFixed(2)),
      criticalIssues: value.criticalIssues,
    }))
    .sort((a, b) => b.averageIssuesPerPage - a.averageIssuesPerPage)
    .slice(0, 12);
}

function buildTopProblemPages(pages: PageAudit[]): ProblemPage[] {
  const severityWeights: Record<IssueSeverity, number> = {
    critical: 45,
    high: 24,
    medium: 12,
    low: 5,
  };

  return pages
    .map((page) => {
      let criticalIssues = 0;
      let highIssues = 0;
      let mediumIssues = 0;
      let lowIssues = 0;

      for (const issue of page.issues) {
        if (issue.severity === "critical") criticalIssues += 1;
        if (issue.severity === "high") highIssues += 1;
        if (issue.severity === "medium") mediumIssues += 1;
        if (issue.severity === "low") lowIssues += 1;
      }

      const weightedIssueScore = page.issues.reduce((sum, issue) => sum + severityWeights[issue.severity], 0);
      const statusPenalty = page.status >= 500 ? 25 : page.status >= 400 ? 15 : 0;
      const redirectPenalty = page.redirects.length * 2;

      const riskScore = clampScore(weightedIssueScore + statusPenalty + redirectPenalty);

      return {
        url: page.finalUrl,
        pageType: page.pageType,
        status: page.status,
        issueCount: page.issues.length,
        riskScore,
        criticalIssues,
        highIssues,
        mediumIssues,
        lowIssues,
        topIssues: page.issues.slice(0, 3).map((issue) => issue.label),
      } satisfies ProblemPage;
    })
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 20);
}

function buildCategoryScores(
  pages: PageAudit[],
  orphanPages: number,
  socialSummary: SocialSummary,
  domainSummary: DomainSummary,
  networkSignals: DomainNetworkSignals,
  sitemapProcessedCount: number,
): CategoryComputation[] {
  const total = pages.length || 1;

  const titleQuality = toPercent(
    pages.filter((page) => page.titleLength >= 20 && page.titleLength <= 65).length,
    total,
  );
  const metaQuality = toPercent(
    pages.filter((page) => page.metaDescriptionLength >= 70 && page.metaDescriptionLength <= 160).length,
    total,
  );
  const h1Quality = toPercent(pages.filter((page) => page.headingCounts.h1 === 1).length, total);
  const canonicalCoverage = toPercent(pages.filter((page) => Boolean(page.canonical)).length, total);
  const schemaCoverage = toPercent(pages.filter((page) => page.hasSchema).length, total);
  const altCoverage = toPercent(pages.filter((page) => page.images === 0 || page.imagesMissingAlt === 0).length, total);
  const contentDepth = toPercent(
    pages.filter((page) => page.pageType === "Homepage" || page.wordCount >= 120 || page.wordCount === 0).length,
    total,
  );

  const onPageScore = clampScore(
    titleQuality * 0.18
    + metaQuality * 0.14
    + h1Quality * 0.14
    + canonicalCoverage * 0.14
    + schemaCoverage * 0.14
    + altCoverage * 0.13
    + contentDepth * 0.13,
  );

  const internalLinkCoverage = toPercent(pages.filter((page) => page.internalLinks > 0).length, total);
  const orphanRatio = toPercent(Math.max(0, total - orphanPages), total);
  const friendlyUrls = toPercent(pages.filter((page) => page.urlPatternIssues.length === 0).length, total);
  const healthyStatuses = toPercent(pages.filter((page) => page.status === 0 || page.status < 400).length, total);
  const externalLinkCoverage = toPercent(pages.filter((page) => page.externalLinks > 0).length, total);

  const linksScore = clampScore(
    internalLinkCoverage * 0.3
    + orphanRatio * 0.28
    + friendlyUrls * 0.2
    + healthyStatuses * 0.12
    + externalLinkCoverage * 0.1,
  );

  const viewportCoverage = toPercent(pages.filter((page) => page.hasViewport).length, total);
  const noErrorPages = toPercent(pages.filter((page) => page.status === 0 || page.status < 400).length, total);
  const noLongRedirects = toPercent(pages.filter((page) => page.redirects.length <= 1).length, total);
  const indexableCoverage = toPercent(pages.filter((page) => !page.noindex).length, total);
  const readableRenderRatio = toPercent(pages.filter((page) => page.renderedTextRatio >= 0.03).length, total);

  const usabilityScore = clampScore(
    viewportCoverage * 0.32
    + noErrorPages * 0.24
    + noLongRedirects * 0.2
    + indexableCoverage * 0.14
    + readableRenderRatio * 0.1,
  );

  const fastResponses = toPercent(pages.filter((page) => page.responseTimeMs <= 1_200).length, total);
  const lightHtml = toPercent(pages.filter((page) => page.htmlSizeBytes <= 200 * 1024).length, total);
  const noRedirects = toPercent(pages.filter((page) => page.redirects.length === 0).length, total);
  const compressed = toPercent(pages.filter((page) => page.isCompressed).length, total);
  const okStatus = toPercent(pages.filter((page) => page.status === 0 || page.status < 400).length, total);

  const performanceScore = clampScore(
    fastResponses * 0.3
    + lightHtml * 0.24
    + noRedirects * 0.2
    + compressed * 0.16
    + okStatus * 0.1,
  );

  const profileCoverage = toPercent(
    Object.values(socialSummary.profileCounts).filter((count) => count > 0).length,
    SOCIAL_PLATFORMS.length,
  );
  const openGraphCoverage = toPercent(socialSummary.openGraphPages, total);
  const twitterCoverage = toPercent(socialSummary.twitterCardPages, total);
  const pixelCoverage = toPercent(socialSummary.facebookPixelPages, total);

  const socialScore = clampScore(
    profileCoverage * 0.38
    + openGraphCoverage * 0.32
    + twitterCoverage * 0.2
    + pixelCoverage * 0.1,
  );

  const hasHttps = toPercent(pages.filter((page) => page.finalUrl.startsWith("https://")).length, total);
  const robotsSignal = domainSummary.robotsTxt.reachable ? 100 : 0;
  const sitemapSignal = sitemapProcessedCount > 0 ? 100 : 0;
  const spfSignal = networkSignals.hasSpfRecord ? 100 : 0;
  const dmarcSignal = networkSignals.hasDmarcRecord ? 100 : 0;

  const otherScore = clampScore(
    robotsSignal * 0.2
    + sitemapSignal * 0.2
    + spfSignal * 0.25
    + dmarcSignal * 0.25
    + hasHttps * 0.1,
  );

  return [
    { category: "on-page", score: onPageScore },
    { category: "links", score: linksScore },
    { category: "usability", score: usabilityScore },
    { category: "performance", score: performanceScore },
    { category: "social", score: socialScore },
    { category: "other", score: otherScore },
  ];
}

function buildRecommendations(
  issueBreakdown: IssueAggregate[],
  categoryScores: CategoryComputation[],
  socialSummary: SocialSummary,
  networkSignals: DomainNetworkSignals,
  totalPages: number,
): Recommendation[] {
  const recommendations: Recommendation[] = [];

  const severityBonus: Record<IssueSeverity, number> = {
    critical: 35,
    high: 25,
    medium: 16,
    low: 8,
  };

  for (const issue of issueBreakdown) {
    const template = ISSUE_RECOMMENDATION_TEMPLATES[issue.code];
    if (!template) {
      continue;
    }

    const prevalence = totalPages > 0 ? (issue.count / totalPages) * 100 : 0;
    const impactScore = clampScore(prevalence + severityBonus[issue.severity]);

    recommendations.push({
      id: `issue-${issue.code}`,
      title: template.title,
      category: template.category,
      priority: template.priority,
      pagesAffected: issue.count,
      impactScore,
      effortScore: template.effortScore,
      confidenceScore: template.confidenceScore,
      rationale: template.rationale,
      action: template.action,
    });
  }

  if (!networkSignals.hasSpfRecord) {
    recommendations.push({
      id: "signal-spf",
      title: "Publish SPF DNS record",
      category: "other",
      priority: "low",
      pagesAffected: 0,
      impactScore: 48,
      effortScore: 22,
      confidenceScore: 91,
      rationale: "SPF helps reduce email spoofing and improves deliverability trust.",
      action: "Add an SPF TXT record at your root domain and align sending providers.",
    });
  }

  if (!networkSignals.hasDmarcRecord) {
    recommendations.push({
      id: "signal-dmarc",
      title: "Publish DMARC DNS record",
      category: "other",
      priority: "low",
      pagesAffected: 0,
      impactScore: 52,
      effortScore: 25,
      confidenceScore: 92,
      rationale: "DMARC improves sender policy enforcement and protects brand trust.",
      action: "Add a _dmarc TXT record with monitoring policy and reporting mailbox.",
    });
  }

  const missingProfiles = SOCIAL_PLATFORMS.filter((platform) => socialSummary.profileCounts[platform] === 0);
  for (const platform of missingProfiles) {
    recommendations.push({
      id: `social-${platform}`,
      title: `Add and link a ${platform} profile`,
      category: "social",
      priority: "low",
      pagesAffected: 0,
      impactScore: 38,
      effortScore: 18,
      confidenceScore: 78,
      rationale: "Linked profiles strengthen brand trust and social discovery signals.",
      action: `Create an official ${platform} profile and link it from the homepage/footer.`,
    });
  }

  for (const categoryScore of categoryScores) {
    if (categoryScore.score >= 70) {
      continue;
    }

    recommendations.push({
      id: `category-${categoryScore.category}`,
      title: `Lift your ${CATEGORY_LABELS[categoryScore.category]} score above 70`,
      category: categoryScore.category,
      priority: categoryScore.score < 50 ? "high" : "medium",
      pagesAffected: 0,
      impactScore: clampScore(100 - categoryScore.score),
      effortScore: 55,
      confidenceScore: 80,
      rationale: `${CATEGORY_LABELS[categoryScore.category]} currently underperforms compared to other categories.`,
      action: "Start with high-priority recommendations in this category and re-run the crawl after fixes.",
    });
  }

  const unique = new Map<string, Recommendation>();
  for (const recommendation of recommendations) {
    if (!unique.has(recommendation.id)) {
      unique.set(recommendation.id, recommendation);
    }
  }

  return [...unique.values()]
    .sort((a, b) => {
      if (PRIORITY_ORDER[a.priority] !== PRIORITY_ORDER[b.priority]) {
        return PRIORITY_ORDER[b.priority] - PRIORITY_ORDER[a.priority];
      }

      if (a.impactScore !== b.impactScore) {
        return b.impactScore - a.impactScore;
      }

      return a.effortScore - b.effortScore;
    })
    .slice(0, RECOMMENDATION_LIMIT);
}

function finalizeCategoryScores(
  computed: CategoryComputation[],
  recommendations: Recommendation[],
): CategoryScore[] {
  const recommendationCount = new Map<AuditCategory, number>();

  for (const recommendation of recommendations) {
    recommendationCount.set(
      recommendation.category,
      (recommendationCount.get(recommendation.category) ?? 0) + 1,
    );
  }

  return computed.map((entry) => ({
    category: entry.category,
    label: CATEGORY_LABELS[entry.category],
    score: entry.score,
    grade: gradeFromScore(entry.score),
    summary: scoreSummary(entry.score),
    recommendationCount: recommendationCount.get(entry.category) ?? 0,
  }));
}

function calculateOverallScore(categoryScores: CategoryComputation[]): number {
  const weights: Record<AuditCategory, number> = {
    "on-page": 0.28,
    links: 0.2,
    usability: 0.17,
    performance: 0.2,
    social: 0.1,
    other: 0.05,
  };

  const total = categoryScores.reduce((sum, entry) => sum + (entry.score * weights[entry.category]), 0);
  return clampScore(total);
}

async function collectDomainNetworkSignals(hostname: string): Promise<DomainNetworkSignals> {
  const hostCandidates = [hostname.toLowerCase()];
  if (hostname.toLowerCase().startsWith("www.")) {
    hostCandidates.push(hostname.slice(4).toLowerCase());
  }

  const uniqueCandidates = [...new Set(hostCandidates)];

  let dnsServers: string[] = [];
  for (const host of uniqueCandidates) {
    try {
      const values = await resolveNs(host);
      if (values.length > 0) {
        dnsServers = values;
        break;
      }
    } catch {
      // ignore
    }
  }

  let ipAddresses: string[] = [];
  try {
    const addresses = await lookup(hostname, { all: true });
    ipAddresses = [...new Set(addresses.map((address) => address.address))];
  } catch {
    ipAddresses = [];
  }

  let hasSpfRecord = false;
  for (const host of uniqueCandidates) {
    try {
      const txtRecords = await resolveTxt(host);
      const flattened = txtRecords.map((record) => record.join("").toLowerCase());
      if (flattened.some((record) => record.includes("v=spf1"))) {
        hasSpfRecord = true;
        break;
      }
    } catch {
      // ignore
    }
  }

  let hasDmarcRecord = false;
  for (const host of uniqueCandidates) {
    try {
      const txtRecords = await resolveTxt(`_dmarc.${host}`);
      const flattened = txtRecords.map((record) => record.join("").toLowerCase());
      if (flattened.some((record) => record.includes("v=dmarc1"))) {
        hasDmarcRecord = true;
        break;
      }
    } catch {
      // ignore
    }
  }

  return {
    dnsServers,
    ipAddresses,
    hasSpfRecord,
    hasDmarcRecord,
  };
}

function buildTechnologySummary(
  domainSummary: DomainSummary,
  pages: PageAudit[],
  networkSignals: DomainNetworkSignals,
): TechnologySummary {
  const detectedTechnologies = new Set<string>(domainSummary.techStack);
  const analyticsTools = new Set<string>();

  for (const page of pages) {
    for (const tool of page.analyticsTools) {
      analyticsTools.add(tool);
    }
  }

  return {
    detectedTechnologies: [...detectedTechnologies].sort((a, b) => a.localeCompare(b)),
    analyticsTools: [...analyticsTools].sort((a, b) => a.localeCompare(b)),
    dnsServers: networkSignals.dnsServers,
    ipAddresses: networkSignals.ipAddresses,
    hasSpfRecord: networkSignals.hasSpfRecord,
    hasDmarcRecord: networkSignals.hasDmarcRecord,
  };
}

function buildFreeFeatureHighlights(): string[] {
  return [
    "Automated sitemap discovery from robots.txt and common sitemap paths",
    "Multi-sitemap crawling with sitemap index recursion",
    "Page-level technical SEO extraction (titles, meta, headings, canonicals, robots directives)",
    "Structured data detection with schema type breakdown",
    "Internal link graph analysis with orphan-page detection",
    "Social metadata checks (Open Graph, X/Twitter Cards, profile links, Facebook Pixel)",
    "Content depth and readability signals (word count, rendered text ratio)",
    "URL quality checks (query params, deep paths, encoded characters, underscores)",
    "Domain-level DNS hygiene checks (SPF and DMARC)",
    "Actionable recommendation engine with priority, impact, effort, and confidence scoring",
  ];
}

export async function scanDomain(domainInput: string): Promise<DomainSummary> {
  const siteUrl = normalizeDomainInput(domainInput);
  const homepageUrl = normalizePageUrl(`${siteUrl.origin}/`);

  let homepageTrace: FetchTraceResult | null = null;

  try {
    homepageTrace = await fetchWithRedirectTrace(homepageUrl);
  } catch {
    homepageTrace = null;
  }

  const homepageHtml = homepageTrace?.body ?? "";
  const $ = load(homepageHtml || "<html></html>");
  const title = $("title").first().text().trim();
  const description = $("meta[name='description']").attr("content")?.trim() ?? "";
  const language = $("html").attr("lang")?.trim() ?? "";

  let robotsBody = "";
  let robotsStatus: number | undefined;
  const robotsUrl = `${siteUrl.origin}/robots.txt`;

  try {
    const robotsTrace = await fetchWithRedirectTrace(robotsUrl);
    robotsStatus = robotsTrace.status;
    if (robotsTrace.status < 400) {
      robotsBody = robotsTrace.body;
    }
  } catch {
    robotsStatus = undefined;
  }

  const sitemapCandidates = await discoverSitemapCandidates(siteUrl, robotsBody);

  return {
    input: domainInput,
    normalized: siteUrl.origin,
    homepageUrl,
    finalUrl: homepageTrace?.finalUrl,
    status: homepageTrace?.status,
    server: homepageTrace?.headers.server,
    poweredBy: homepageTrace?.headers["x-powered-by"],
    title: title || undefined,
    description: description || undefined,
    language: language || undefined,
    techStack: detectTechStack(homepageHtml, homepageTrace?.headers ?? {}),
    robotsTxt: {
      url: robotsUrl,
      reachable: typeof robotsStatus === "number" && robotsStatus < 400,
      status: robotsStatus,
    },
    sitemapCandidates,
  };
}

export async function runSiteAudit(
  domainInput: string,
  sitemapInputs: string[],
): Promise<SiteAuditResult> {
  const siteUrl = normalizeDomainInput(domainInput);

  const domainSummary = await scanDomain(domainInput);

  let sitemaps = sitemapInputs
    .map((sitemap) => sitemap.trim())
    .filter(Boolean)
    .map((sitemap) => normalizeAbsoluteUrl(sitemap, siteUrl.origin))
    .filter((sitemap): sitemap is string => Boolean(sitemap));

  if (sitemaps.length === 0) {
    sitemaps = domainSummary.sitemapCandidates
      .filter((candidate) => candidate.reachable)
      .map((candidate) => candidate.url);
  }

  if (sitemaps.length === 0) {
    sitemaps = [`${siteUrl.origin}/sitemap.xml`];
  }

  const uniqueSitemaps = [...new Set(sitemaps)].slice(0, MAX_SITEMAPS_TO_PROCESS);

  const sitemapCrawl = await collectUrlsFromSitemaps(siteUrl, uniqueSitemaps);

  let urlsToAudit = sitemapCrawl.discoveredUrls;
  if (urlsToAudit.length === 0) {
    urlsToAudit = [`${siteUrl.origin}/`];
  }

  const auditedPages = await mapWithConcurrency(
    urlsToAudit.slice(0, MAX_URLS_TO_AUDIT),
    PAGE_CRAWL_CONCURRENCY,
    async (url) => auditPage(url, siteUrl.hostname),
  );

  const orphanPages = addOrphanIssues(auditedPages, siteUrl);
  addDuplicateMetadataIssues(auditedPages);

  const { issueBreakdown, severityBreakdown, issueExamples } = aggregateIssues(auditedPages);
  const distributions = buildDistributionMaps(auditedPages);
  const passRates = buildPassRates(auditedPages);
  const healthScore = calculateHealthScore(auditedPages);
  const socialSummary = buildSocialSummary(auditedPages);
  const linkSummary = buildLinkSummary(auditedPages);
  const contentSummary = buildContentSummary(auditedPages);
  const performanceSummary = buildPerformanceSummary(auditedPages);
  const pageTypeIssueSummary = buildPageTypeIssueSummary(auditedPages);
  const topProblemPages = buildTopProblemPages(auditedPages);
  const schemaTypeDistribution = buildSchemaTypeDistribution(auditedPages);

  const networkSignals = await collectDomainNetworkSignals(siteUrl.hostname);
  const computedCategoryScores = buildCategoryScores(
    auditedPages,
    orphanPages,
    socialSummary,
    domainSummary,
    networkSignals,
    sitemapCrawl.processedSitemaps.length,
  );

  const recommendations = buildRecommendations(
    issueBreakdown,
    computedCategoryScores,
    socialSummary,
    networkSignals,
    auditedPages.length,
  );

  const categoryScores = finalizeCategoryScores(computedCategoryScores, recommendations);
  const overallScore = calculateOverallScore(computedCategoryScores);
  const overallGrade = gradeFromScore(overallScore);

  const technologySummary = buildTechnologySummary(domainSummary, auditedPages, networkSignals);

  return {
    summary: {
      generatedAt: new Date().toISOString(),
      totalSitemapsProvided: uniqueSitemaps.length,
      totalSitemapsProcessed: sitemapCrawl.processedSitemaps.length,
      totalUrlsDiscovered: sitemapCrawl.discoveredUrls.length,
      totalUrlsAudited: auditedPages.length,
      crawlLimitReached: sitemapCrawl.crawlLimitReached,
      healthScore,
      orphanPages,
      overallScore,
      overallGrade,
      recommendationCount: recommendations.length,
    },
    pages: auditedPages,
    issueBreakdown,
    issueExamples,
    severityBreakdown,
    statusDistribution: distributions.statusDistribution,
    pageTypeDistribution: distributions.pageTypeDistribution,
    pageTypeIssueSummary,
    folderDistribution: distributions.folderDistribution,
    depthDistribution: distributions.depthDistribution,
    schemaTypeDistribution,
    categoryScores,
    recommendations,
    topProblemPages,
    passRates,
    socialSummary,
    linkSummary,
    contentSummary,
    performanceSummary,
    technologySummary,
    freeFeatureHighlights: buildFreeFeatureHighlights(),
    processedSitemaps: sitemapCrawl.processedSitemaps,
    failedSitemaps: sitemapCrawl.failedSitemaps,
  };
}

function calculateSinglePageScore(checks: PageAuditCheck[], issues: PageIssue[]): number {
  const scoredChecks = checks.filter((check) => check.status !== "info");

  const weightedPassed = scoredChecks.reduce((sum, check) => {
    if (check.status === "pass") {
      return sum + 1;
    }

    if (check.status === "warning") {
      return sum + 0.55;
    }

    return sum;
  }, 0);

  const baseScore = scoredChecks.length > 0
    ? (weightedPassed / scoredChecks.length) * 100
    : 0;

  const issueWeights: Record<IssueSeverity, number> = {
    critical: 8,
    high: 5,
    medium: 2.5,
    low: 1,
  };

  const penaltyRaw = issues.reduce((sum, issue) => sum + issueWeights[issue.severity], 0);
  const penalty = Math.min(30, Math.round(penaltyRaw / 3));

  return clampScore(baseScore - penalty);
}

function checkStatusForLength(
  length: number,
  idealMin: number,
  idealMax: number,
  warningMin: number,
): PageCheckStatus {
  if (length <= 0) {
    return "fail";
  }

  if (length >= idealMin && length <= idealMax) {
    return "pass";
  }

  if (length >= warningMin) {
    return "warning";
  }

  return "fail";
}

export async function runSinglePageAudit(pageInput: string): Promise<SinglePageAuditResult> {
  const parsedInput = normalizePageInput(pageInput);
  const normalizedUrl = normalizePageUrl(parsedInput.toString());
  const baseHost = parsedInput.hostname;

  const page = await auditPage(normalizedUrl, baseHost);

  let primaryTrace: FetchTraceResult | null = null;
  try {
    primaryTrace = await fetchWithRedirectTrace(normalizedUrl);
  } catch {
    primaryTrace = null;
  }

  const finalUrl = normalizePageUrl(primaryTrace?.finalUrl ?? page.finalUrl ?? normalizedUrl);
  const finalUrlObject = new URL(finalUrl);
  const headers = primaryTrace?.headers ?? {};
  const html = primaryTrace?.body ?? "";
  const contentType = headers["content-type"] ?? "";
  const $ = load(html || "<html></html>");

  const title = page.title || $("title").first().text().trim();
  const metaDescription = page.metaDescription || ($("meta[name='description']").attr("content")?.trim() ?? "");
  const viewport = $("meta[name='viewport']").attr("content")?.trim() ?? "";
  const charset = $("meta[charset]").attr("charset")?.trim() ?? "";
  const lang = $("html").attr("lang")?.trim() ?? "";

  const canonicalRaw = $("link[rel='canonical']").attr("href")?.trim() || page.canonical;
  const canonical = canonicalRaw
    ? normalizeAbsoluteUrl(canonicalRaw, finalUrl) ?? canonicalRaw
    : "";

  let canonicalIsAbsolute = false;
  if (canonical) {
    try {
      new URL(canonical);
      canonicalIsAbsolute = true;
    } catch {
      canonicalIsAbsolute = false;
    }
  }

  const canonicalNormalized = canonical
    ? normalizeAbsoluteUrl(canonical, finalUrl) ?? canonical
    : "";
  const canonicalMatchesFinalUrl = Boolean(canonicalNormalized) && canonicalNormalized === finalUrl;

  const robotsMeta = [
    $("meta[name='robots']").attr("content")?.trim(),
    $("meta[name='googlebot']").attr("content")?.trim(),
  ]
    .filter(Boolean)
    .join(", ");

  const xRobotsTag = headers["x-robots-tag"] ?? "";
  const noindexMeta = robotsMeta.toLowerCase().includes("noindex");
  const noindexHeader = xRobotsTag.toLowerCase().includes("noindex");

  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const wordCount = bodyText ? bodyText.split(" ").length : page.wordCount;
  const sentenceCount = bodyText
    ? bodyText.split(/[.!?]+/).map((sentence) => sentence.trim()).filter(Boolean).length
    : 0;
  const paragraphCount = $("p").length;

  const textSizeBytes = Buffer.byteLength(bodyText, "utf8");
  const htmlSizeBytes = primaryTrace
    ? Buffer.byteLength(primaryTrace.body, "utf8")
    : page.htmlSizeBytes;
  const renderedTextRatio = htmlSizeBytes > 0
    ? Number((textSizeBytes / htmlSizeBytes).toFixed(3))
    : page.renderedTextRatio;
  const averageWordsPerSentence = sentenceCount > 0
    ? Number((wordCount / sentenceCount).toFixed(1))
    : 0;

  const externalDomainSet = new Set<string>();

  $("a[href]").each((_, element) => {
    const href = $(element).attr("href")?.trim();
    if (!href) {
      return;
    }

    const absolute = normalizeAbsoluteUrl(href, finalUrl);
    if (!absolute) {
      return;
    }

    const parsed = new URL(absolute);
    if (!isInternalHost(parsed.hostname, finalUrlObject.hostname)) {
      externalDomainSet.add(parsed.hostname.replace(/^www\./i, "").toLowerCase());
    }
  });

  const schemaTypesSet = new Set<string>(page.schemaTypes);
  let jsonLdValidBlocks = 0;
  let jsonLdInvalidBlocks = 0;
  const jsonLdErrors: string[] = [];

  $("script[type='application/ld+json']").each((index, element) => {
    const payload = $(element).contents().text().trim();
    if (!payload) {
      return;
    }

    try {
      const parsedPayload = JSON.parse(payload) as unknown;
      jsonLdValidBlocks += 1;
      extractSchemaTypesFromJson(parsedPayload, schemaTypesSet);
    } catch (error) {
      jsonLdInvalidBlocks += 1;
      if (jsonLdErrors.length < 8) {
        const message = error instanceof Error ? error.message : "Invalid JSON-LD";
        jsonLdErrors.push(`Block ${index + 1}: ${message}`);
      }
    }
  });

  const microdataItemscopeCount = $("[itemscope]").length;
  const schemaTypes = [...schemaTypesSet].sort((a, b) => a.localeCompare(b));
  const schemaBlocks = Math.max(
    page.schemaBlocks,
    jsonLdValidBlocks + jsonLdInvalidBlocks + microdataItemscopeCount,
  );
  const hasSchema = page.hasSchema || schemaTypes.length > 0 || schemaBlocks > 0;
  const hasLocalBusinessSchema = page.hasLocalBusinessSchema
    || schemaTypes.some((schemaType) => /localbusiness/i.test(schemaType));

  const openGraphTags: Record<string, string> = {};
  $("meta[property^='og:']").each((_, element) => {
    const property = $(element).attr("property")?.trim().toLowerCase();
    const value = $(element).attr("content")?.trim();

    if (!property || !value) {
      return;
    }

    if (!openGraphTags[property]) {
      openGraphTags[property] = value;
    }
  });

  const twitterTags: Record<string, string> = {};
  $("meta[name^='twitter:'],meta[property^='twitter:']").each((_, element) => {
    const key = ($(element).attr("name") ?? $(element).attr("property"))?.trim().toLowerCase();
    const value = $(element).attr("content")?.trim();

    if (!key || !value) {
      return;
    }

    if (!twitterTags[key]) {
      twitterTags[key] = value;
    }
  });

  const hasOpenGraph = page.hasOpenGraph || Object.keys(openGraphTags).length > 0;
  const hasTwitterCard = page.hasTwitterCard || Boolean(twitterTags["twitter:card"]);
  const hasFacebookPixel = page.hasFacebookPixel
    || html.toLowerCase().includes("fbq(")
    || html.toLowerCase().includes("connect.facebook.net/en_us/fbevents.js");

  const strictTransportSecurity = headers["strict-transport-security"] ?? "";
  const contentSecurityPolicy = headers["content-security-policy"] ?? "";
  const xFrameOptions = headers["x-frame-options"] ?? "";
  const xContentTypeOptions = headers["x-content-type-options"] ?? "";
  const referrerPolicy = headers["referrer-policy"] ?? "";
  const permissionsPolicy = headers["permissions-policy"] ?? "";

  const robotsTxtUrl = `${finalUrlObject.origin}/robots.txt`;
  let robotsTxtReachable = false;
  let robotsTxtStatus: number | undefined;
  let robotsBody = "";

  try {
    const robotsTrace = await fetchWithRedirectTrace(robotsTxtUrl);
    robotsTxtStatus = robotsTrace.status;
    robotsTxtReachable = robotsTrace.status < 400;
    if (robotsTrace.status < 500) {
      robotsBody = robotsTrace.body;
    }
  } catch {
    robotsTxtStatus = undefined;
  }

  const robotsRuleMatch = robotsBody
    ? evaluateRobotsForUserAgent(robotsBody, finalUrlObject, "googlebot")
    : { blocked: false };

  const robotsEvaluation: RobotsEvaluation = {
    robotsTxtUrl,
    robotsTxtReachable,
    robotsTxtStatus,
    blockedForGooglebot: robotsRuleMatch.blocked,
    matchedRule: robotsRuleMatch.matchedRule,
  };

  const httpStatusIndexable = page.status >= 200 && page.status < 300;
  const indexable = httpStatusIndexable
    && !noindexMeta
    && !noindexHeader
    && !robotsEvaluation.blockedForGooglebot;

  let googlebotTrace: FetchTraceResult | null = null;
  let googlebotError = "";

  try {
    googlebotTrace = await fetchWithRedirectTrace(normalizedUrl, {
      userAgent: GOOGLEBOT_USER_AGENT,
      acceptLanguage: "en-US,en;q=0.8",
    });
  } catch (error) {
    googlebotError = error instanceof Error ? error.message : "Googlebot simulation request failed.";
  }

  const googlebotFinalUrl = googlebotTrace
    ? normalizePageUrl(googlebotTrace.finalUrl)
    : "";
  const sameStatus = googlebotTrace !== null && googlebotTrace.status === page.status;
  const sameFinalUrl = googlebotTrace !== null && googlebotFinalUrl === finalUrl;

  const regularHtmlBytes = Buffer.byteLength(html, "utf8");
  const googlebotHtmlBytes = Buffer.byteLength(googlebotTrace?.body ?? "", "utf8");

  let htmlParityRatio = 0;
  if (regularHtmlBytes === 0 && googlebotHtmlBytes === 0) {
    htmlParityRatio = 1;
  } else if (regularHtmlBytes > 0 && googlebotHtmlBytes > 0) {
    htmlParityRatio = Number(
      (Math.min(regularHtmlBytes, googlebotHtmlBytes) / Math.max(regularHtmlBytes, googlebotHtmlBytes)).toFixed(3),
    );
  }

  const googlebotNotes: string[] = [];
  if (googlebotTrace) {
    if (!sameStatus) {
      googlebotNotes.push(`Status differs: browser ${page.status || "-"} vs Googlebot ${googlebotTrace.status}.`);
    }

    if (!sameFinalUrl) {
      googlebotNotes.push("Final URL differs between browser crawl and Googlebot crawl.");
    }

    if (htmlParityRatio > 0 && htmlParityRatio < 0.65) {
      googlebotNotes.push("Large HTML size difference between browser and Googlebot responses.");
    }

    if (googlebotTrace.status === 403 || googlebotTrace.status === 429) {
      googlebotNotes.push("Googlebot may be blocked or rate-limited by this URL.");
    }
  } else if (googlebotError) {
    googlebotNotes.push(googlebotError);
  }

  const checks: PageAuditCheck[] = [];
  const addCheck = (
    id: string,
    category: PageAuditCheck["category"],
    label: string,
    status: PageCheckStatus,
    details: string,
    recommendation?: string,
  ): void => {
    checks.push({
      id,
      category,
      label,
      status,
      details,
      recommendation,
    });
  };

  addCheck(
    "http-status",
    "crawl",
    "HTTP status returns a crawlable response",
    page.status >= 200 && page.status < 300 ? "pass" : "fail",
    `Status is ${page.status || "unavailable"}.`,
    "Ensure this URL returns a stable 200 response for users and crawlers.",
  );

  addCheck(
    "redirect-depth",
    "crawl",
    "Redirect chain depth is controlled",
    page.redirects.length <= 1 ? "pass" : page.redirects.length <= 3 ? "warning" : "fail",
    page.redirects.length > 0
      ? `Redirect chain has ${page.redirects.length} hop(s).`
      : "No redirects before final URL.",
    "Update internal links, canonicals, and sitemap entries to point to the final URL directly.",
  );

  addCheck(
    "response-time",
    "crawl",
    "Server response time is healthy",
    page.responseTimeMs <= 1_000 ? "pass" : page.responseTimeMs <= 2_000 ? "warning" : "fail",
    `Response time is ${page.responseTimeMs}ms.`,
    "Reduce backend latency and use caching/CDN to keep response times under 1s.",
  );

  addCheck(
    "https",
    "security",
    "Page resolves over HTTPS",
    finalUrlObject.protocol === "https:" ? "pass" : "fail",
    `Final protocol is ${finalUrlObject.protocol}.`,
    "Serve this URL over HTTPS and enforce redirects from HTTP.",
  );

  addCheck(
    "compression",
    "crawl",
    "Response compression is enabled",
    page.isCompressed ? "pass" : "warning",
    page.isCompressed ? "Compressed transfer detected." : "No compression header detected.",
    "Enable gzip or brotli compression to reduce transfer payload.",
  );

  addCheck(
    "robots-txt",
    "indexability",
    "robots.txt is reachable",
    robotsEvaluation.robotsTxtReachable ? "pass" : "warning",
    robotsEvaluation.robotsTxtReachable
      ? `robots.txt reachable (HTTP ${robotsEvaluation.robotsTxtStatus ?? "-"})`
      : "robots.txt is missing or unreachable.",
    "Serve a valid robots.txt so crawler directives remain explicit and predictable.",
  );

  addCheck(
    "robots-googlebot",
    "indexability",
    "robots.txt does not block Googlebot",
    robotsEvaluation.blockedForGooglebot ? "fail" : "pass",
    robotsEvaluation.blockedForGooglebot
      ? `Blocked by robots rule: ${robotsEvaluation.matchedRule ?? "unknown"}`
      : "No blocking robots rule matched for Googlebot.",
    "Allow Googlebot to crawl this path unless blocking is intentional.",
  );

  addCheck(
    "indexing-directive",
    "indexability",
    "No noindex directive is present",
    noindexMeta || noindexHeader ? "fail" : "pass",
    noindexMeta || noindexHeader
      ? `Noindex detected (${[noindexMeta ? "meta" : "", noindexHeader ? "header" : ""].filter(Boolean).join(", ")}).`
      : "No noindex directive detected in meta tags or headers.",
    "Remove noindex directives for pages intended to rank.",
  );

  addCheck(
    "canonical-present",
    "indexability",
    "Canonical URL is declared",
    canonical ? "pass" : "warning",
    canonical ? `Canonical is ${canonical}.` : "Canonical tag is missing.",
    "Add a self-referential canonical tag for indexable pages.",
  );

  addCheck(
    "canonical-target",
    "indexability",
    "Canonical target matches final URL",
    canonical
      ? canonicalMatchesFinalUrl
        ? "pass"
        : "warning"
      : "info",
    canonical
      ? canonicalMatchesFinalUrl
        ? "Canonical aligns with final URL."
        : "Canonical points to a different URL."
      : "Skipped because canonical is missing.",
    "Point canonical to the preferred final indexable URL if this page should rank.",
  );

  addCheck(
    "title",
    "metadata",
    "Title tag quality",
    checkStatusForLength(title.length, 30, 60, 15),
    title
      ? `Title length is ${title.length} characters.`
      : "Title tag is missing.",
    "Write a unique title around 30-60 characters with primary intent terms.",
  );

  addCheck(
    "meta-description",
    "metadata",
    "Meta description quality",
    checkStatusForLength(metaDescription.length, 120, 160, 70),
    metaDescription
      ? `Meta description length is ${metaDescription.length} characters.`
      : "Meta description is missing.",
    "Add a unique 120-160 character description to improve snippet quality.",
  );

  addCheck(
    "h1-count",
    "content",
    "Single clear H1 heading",
    page.headingCounts.h1 === 1 ? "pass" : page.headingCounts.h1 > 1 ? "warning" : "fail",
    `H1 count is ${page.headingCounts.h1}.`,
    "Use one primary H1 that matches the page topic.",
  );

  addCheck(
    "viewport",
    "metadata",
    "Viewport meta exists",
    page.hasViewport ? "pass" : "fail",
    page.hasViewport ? "Viewport tag detected." : "Viewport meta tag is missing.",
    "Add a responsive viewport meta tag for mobile rendering.",
  );

  addCheck(
    "lang-attribute",
    "metadata",
    "HTML language attribute is set",
    lang ? "pass" : "warning",
    lang ? `HTML lang is "${lang}".` : "No HTML lang attribute found.",
    "Set an HTML lang attribute to improve localization and accessibility signals.",
  );

  addCheck(
    "word-count",
    "content",
    "Content depth is sufficient",
    wordCount >= 300 ? "pass" : wordCount >= 120 ? "warning" : "fail",
    `Estimated word count is ${wordCount}.`,
    "Expand content depth for this URL with unique, intent-matched information.",
  );

  addCheck(
    "text-ratio",
    "content",
    "Rendered text to HTML ratio is healthy",
    renderedTextRatio >= 0.12 ? "pass" : renderedTextRatio >= 0.06 ? "warning" : "fail",
    `Rendered text ratio is ${renderedTextRatio}.`,
    "Reduce boilerplate markup and increase meaningful text content.",
  );

  if (page.images > 0) {
    const altCoverage = Math.round(((page.images - page.imagesMissingAlt) / Math.max(1, page.images)) * 100);
    addCheck(
      "image-alt",
      "content",
      "Image alt coverage",
      altCoverage >= 90 ? "pass" : altCoverage >= 70 ? "warning" : "fail",
      `${page.imagesMissingAlt} of ${page.images} images are missing alt text (${altCoverage}% coverage).`,
      "Add descriptive alt text to important content images.",
    );
  } else {
    addCheck(
      "image-alt",
      "content",
      "Image alt coverage",
      "info",
      "No images found on page.",
    );
  }

  addCheck(
    "internal-links",
    "links",
    "Internal linking from page is present",
    page.internalLinks > 0 ? "pass" : "warning",
    `Found ${page.internalLinks} internal links.`,
    "Add contextual internal links to improve crawl pathways and authority flow.",
  );

  addCheck(
    "url-pattern",
    "links",
    "URL pattern is search friendly",
    page.urlPatternIssues.length === 0 ? "pass" : page.urlPatternIssues.length <= 2 ? "warning" : "fail",
    page.urlPatternIssues.length === 0
      ? "URL pattern has no major SEO flags."
      : `URL pattern flags: ${page.urlPatternIssues.join(", ")}.`,
    "Prefer short readable slugs without unnecessary params or special characters.",
  );

  addCheck(
    "schema-presence",
    "schema",
    "Structured data is present",
    hasSchema ? "pass" : "warning",
    hasSchema
      ? `Detected schema types: ${schemaTypes.slice(0, 6).join(", ") || "unknown"}.`
      : "No schema markup detected.",
    "Implement JSON-LD schema aligned to this page template.",
  );

  addCheck(
    "jsonld-validity",
    "schema",
    "JSON-LD blocks parse cleanly",
    jsonLdInvalidBlocks === 0
      ? jsonLdValidBlocks > 0 ? "pass" : "warning"
      : "fail",
    jsonLdInvalidBlocks > 0
      ? `${jsonLdInvalidBlocks} JSON-LD block(s) are invalid.`
      : jsonLdValidBlocks > 0
        ? `${jsonLdValidBlocks} JSON-LD block(s) parsed successfully.`
        : "No JSON-LD blocks found.",
    "Fix malformed JSON-LD syntax and validate schema payloads.",
  );

  const ogCoreCount = ["og:title", "og:description", "og:image", "og:url"]
    .filter((tag) => Boolean(openGraphTags[tag])).length;
  addCheck(
    "open-graph",
    "social",
    "Open Graph coverage",
    ogCoreCount >= 3 ? "pass" : ogCoreCount >= 1 ? "warning" : "fail",
    `Found ${ogCoreCount}/4 core Open Graph tags.`,
    "Add og:title, og:description, og:image, and og:url for stable social previews.",
  );

  addCheck(
    "twitter-card",
    "social",
    "X/Twitter card tag present",
    hasTwitterCard ? "pass" : "warning",
    hasTwitterCard ? "Twitter card tag detected." : "Twitter card metadata missing.",
    "Add twitter:card and supporting tags for X share previews.",
  );

  addCheck(
    "hsts",
    "security",
    "HSTS header present",
    strictTransportSecurity ? "pass" : "warning",
    strictTransportSecurity ? "Strict-Transport-Security header detected." : "HSTS header missing.",
    "Enable Strict-Transport-Security to enforce HTTPS at browser level.",
  );

  addCheck(
    "csp",
    "security",
    "Content Security Policy present",
    contentSecurityPolicy ? "pass" : "warning",
    contentSecurityPolicy ? "Content-Security-Policy header detected." : "CSP header missing.",
    "Set a content security policy to reduce script injection risk.",
  );

  addCheck(
    "x-content-type-options",
    "security",
    "X-Content-Type-Options present",
    xContentTypeOptions ? "pass" : "warning",
    xContentTypeOptions ? "X-Content-Type-Options header detected." : "X-Content-Type-Options header missing.",
    "Return X-Content-Type-Options: nosniff on HTML responses.",
  );

  if (googlebotTrace) {
    addCheck(
      "googlebot-status",
      "googlebot",
      "Googlebot receives equivalent status",
      sameStatus ? "pass" : "fail",
      `Browser status ${page.status || "-"} vs Googlebot ${googlebotTrace.status}.`,
      "Investigate bot-specific blocking, WAF rules, or cloaking behavior.",
    );

    addCheck(
      "googlebot-final-url",
      "googlebot",
      "Googlebot lands on same final URL",
      sameFinalUrl ? "pass" : "warning",
      sameFinalUrl
        ? "Googlebot and browser resolve to the same final URL."
        : `Browser final URL ${finalUrl}, Googlebot final URL ${googlebotFinalUrl}.`,
      "Align redirects and canonicalization so bots and users reach the same target URL.",
    );

    addCheck(
      "googlebot-html-parity",
      "googlebot",
      "Googlebot HTML parity",
      htmlParityRatio >= 0.8 ? "pass" : htmlParityRatio >= 0.6 ? "warning" : "fail",
      `HTML parity ratio is ${htmlParityRatio}.`,
      "Ensure bot and browser receive equivalent HTML payloads unless intentionally different.",
    );
  } else {
    addCheck(
      "googlebot-fetch",
      "googlebot",
      "Googlebot simulation request",
      "warning",
      googlebotError || "Googlebot simulation could not be completed.",
      "Allow requests from known crawlers and verify bot access rules.",
    );
  }

  addCheck(
    "html-size",
    "crawl",
    "HTML payload size",
    htmlSizeBytes <= 220_000 ? "pass" : htmlSizeBytes <= 500_000 ? "warning" : "fail",
    `HTML size is ${(htmlSizeBytes / 1024).toFixed(1)}KB.`,
    "Trim unnecessary markup and client payload in initial HTML.",
  );

  const passChecks = checks.filter((check) => check.status === "pass").length;
  const warningChecks = checks.filter((check) => check.status === "warning").length;
  const failChecks = checks.filter((check) => check.status === "fail").length;
  const infoChecks = checks.filter((check) => check.status === "info").length;
  const totalChecks = checks.length;

  const overallScore = calculateSinglePageScore(checks, page.issues);
  const overallGrade = gradeFromScore(overallScore);

  const prioritizedActionsSet = new Set<string>();
  for (const check of checks) {
    if ((check.status === "fail" || check.status === "warning") && check.recommendation) {
      prioritizedActionsSet.add(check.recommendation);
    }
  }

  const severityWeight: Record<IssueSeverity, number> = {
    critical: 4,
    high: 3,
    medium: 2,
    low: 1,
  };

  const sortedIssues = [...page.issues]
    .sort((a, b) => severityWeight[b.severity] - severityWeight[a.severity]);
  for (const issue of sortedIssues) {
    prioritizedActionsSet.add(`${issue.label}: ${issue.details}`);
  }

  const prioritizedActions = [...prioritizedActionsSet].slice(0, 14);

  return {
    summary: {
      generatedAt: new Date().toISOString(),
      overallScore,
      overallGrade,
      passChecks,
      warningChecks,
      failChecks,
      infoChecks,
      totalChecks,
      issueCount: page.issues.length,
    },
    inputUrl: pageInput,
    normalizedUrl,
    finalUrl,
    status: page.status,
    statusBucket: page.statusBucket,
    pageType: page.pageType,
    responseTimeMs: page.responseTimeMs,
    redirectCount: page.redirects.length,
    redirects: page.redirects,
    isCompressed: page.isCompressed,
    contentType,
    robotsEvaluation,
    indexability: {
      httpStatusIndexable,
      noindexMeta,
      noindexHeader,
      canonical,
      canonicalIsAbsolute,
      canonicalMatchesFinalUrl,
      robotsMeta: robotsMeta || page.robotsMeta,
      xRobotsTag,
      robotsTxtBlockedForGooglebot: robotsEvaluation.blockedForGooglebot,
      indexable,
    },
    meta: {
      title,
      titleLength: title.length,
      metaDescription,
      metaDescriptionLength: metaDescription.length,
      viewport,
      charset,
      lang,
      canonical,
      hasFavicon: $("link[rel~='icon']").length > 0,
      hasManifest: $("link[rel='manifest']").length > 0,
      hasAmpLink: $("link[rel='amphtml']").length > 0,
      hreflangLinks: page.hreflangLinks,
    },
    content: {
      wordCount,
      sentenceCount,
      paragraphCount,
      averageWordsPerSentence,
      renderedTextRatio,
      htmlSizeBytes,
      textSizeBytes,
      images: page.images,
      imagesMissingAlt: page.imagesMissingAlt,
      headingCounts: page.headingCounts,
    },
    links: {
      totalLinks: page.internalLinks + page.externalLinks,
      internalLinks: page.internalLinks,
      externalLinks: page.externalLinks,
      externalFollowLinks: page.externalFollowLinks,
      externalNofollowLinks: page.externalNofollowLinks,
      outgoingInternalUrls: page.outgoingInternalUrls,
      externalDomains: [...externalDomainSet].sort((a, b) => a.localeCompare(b)),
    },
    schema: {
      hasSchema,
      schemaBlocks,
      schemaTypes,
      hasLocalBusinessSchema,
      jsonLdValidBlocks,
      jsonLdInvalidBlocks,
      jsonLdErrors,
      microdataItemscopeCount,
    },
    social: {
      hasOpenGraph,
      hasTwitterCard,
      hasFacebookPixel,
      openGraphTags,
      twitterTags,
      socialLinks: page.socialLinks,
    },
    security: {
      isHttps: finalUrlObject.protocol === "https:",
      strictTransportSecurity,
      contentSecurityPolicy,
      xFrameOptions,
      xContentTypeOptions,
      referrerPolicy,
      permissionsPolicy,
    },
    serpPreview: {
      title: title || finalUrl,
      description: metaDescription || "No meta description set. Google may choose on-page snippets dynamically.",
      titleLength: title.length,
      descriptionLength: metaDescription.length,
      titleLikelyTruncated: title.length > 60,
      descriptionLikelyTruncated: metaDescription.length > 160,
    },
    googlebot: {
      fetched: Boolean(googlebotTrace),
      error: googlebotError || undefined,
      status: googlebotTrace?.status ?? 0,
      finalUrl: googlebotFinalUrl,
      responseTimeMs: googlebotTrace?.responseTimeMs ?? 0,
      redirectCount: googlebotTrace?.redirects.length ?? 0,
      sameStatus,
      sameFinalUrl,
      htmlParityRatio,
      notes: googlebotNotes,
    },
    checks,
    prioritizedActions,
    page,
  };
}
