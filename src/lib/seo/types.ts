export type IssueSeverity = "critical" | "high" | "medium" | "low";

export type SitemapSource = "robots" | "common-path" | "user-provided";

export type StatusBucket = "2xx" | "3xx" | "4xx" | "5xx" | "other";

export type AuditCategory =
  | "on-page"
  | "links"
  | "usability"
  | "performance"
  | "social"
  | "other";

export type RecommendationPriority = "high" | "medium" | "low";

export type SocialPlatform = "facebook" | "x" | "instagram" | "linkedin" | "youtube";

export interface RedirectHop {
  from: string;
  to: string;
  status: number;
}

export interface SitemapCandidate {
  url: string;
  source: SitemapSource;
  reachable: boolean;
  status?: number;
  error?: string;
}

export interface DomainSummary {
  input: string;
  normalized: string;
  homepageUrl: string;
  finalUrl?: string;
  status?: number;
  server?: string;
  poweredBy?: string;
  title?: string;
  description?: string;
  language?: string;
  techStack: string[];
  robotsTxt: {
    url: string;
    reachable: boolean;
    status?: number;
  };
  sitemapCandidates: SitemapCandidate[];
}

export interface PageIssue {
  code: string;
  label: string;
  severity: IssueSeverity;
  category: AuditCategory;
  details: string;
}

export interface HeadingCounts {
  h1: number;
  h2: number;
  h3: number;
  h4: number;
  h5: number;
  h6: number;
}

export interface UrlPatternSignals {
  hasQuery: boolean;
  hasUnderscore: boolean;
  hasFileExtension: boolean;
  hasEncodedCharacters: boolean;
  depth: number;
  length: number;
}

export interface PageAudit {
  url: string;
  finalUrl: string;
  status: number;
  statusBucket: StatusBucket;
  pageType: string;
  redirects: RedirectHop[];
  responseTimeMs: number;
  isCompressed: boolean;
  title: string;
  titleLength: number;
  metaDescription: string;
  metaDescriptionLength: number;
  canonical: string;
  robotsMeta: string;
  noindex: boolean;
  headingCounts: HeadingCounts;
  internalLinks: number;
  externalLinks: number;
  externalFollowLinks: number;
  externalNofollowLinks: number;
  images: number;
  imagesMissingAlt: number;
  schemaBlocks: number;
  hasSchema: boolean;
  schemaTypes: string[];
  hasLocalBusinessSchema: boolean;
  hreflangLinks: number;
  wordCount: number;
  htmlSizeBytes: number;
  renderedTextRatio: number;
  hasViewport: boolean;
  hasOpenGraph: boolean;
  hasTwitterCard: boolean;
  hasFacebookPixel: boolean;
  analyticsTools: string[];
  socialLinks: Record<SocialPlatform, string[]>;
  urlPatternSignals: UrlPatternSignals;
  urlPatternIssues: string[];
  outgoingInternalUrls: string[];
  issues: PageIssue[];
  error?: string;
}

export interface IssueAggregate {
  code: string;
  label: string;
  severity: IssueSeverity;
  category: AuditCategory;
  count: number;
}

export interface SegmentNode {
  segment: string;
  count: number;
}

export interface PassRate {
  label: string;
  pass: number;
  total: number;
  percentage: number;
}

export interface CategoryScore {
  category: AuditCategory;
  label: string;
  score: number;
  grade: string;
  summary: string;
  recommendationCount: number;
}

export interface Recommendation {
  id: string;
  title: string;
  category: AuditCategory;
  priority: RecommendationPriority;
  pagesAffected: number;
  impactScore: number;
  effortScore: number;
  confidenceScore: number;
  rationale: string;
  action: string;
}

export interface ProblemPage {
  url: string;
  pageType: string;
  status: number;
  issueCount: number;
  riskScore: number;
  criticalIssues: number;
  highIssues: number;
  mediumIssues: number;
  lowIssues: number;
  topIssues: string[];
}

export interface SocialSummary {
  profileCounts: Record<SocialPlatform, number>;
  profiles: Record<SocialPlatform, string[]>;
  openGraphPages: number;
  twitterCardPages: number;
  facebookPixelPages: number;
}

export interface LinkSummary {
  totalLinks: number;
  internalLinks: number;
  externalLinks: number;
  externalFollowLinks: number;
  externalNofollowLinks: number;
  pagesWithNoInternalOutlinks: number;
  pagesWithNoExternalLinks: number;
  pagesWithUnfriendlyUrls: number;
}

export interface ContentSummary {
  averageWordCount: number;
  medianWordCount: number;
  pagesWithThinContent: number;
  pagesWithNoTitle: number;
  pagesWithNoMetaDescription: number;
  pagesWithMissingH1: number;
}

export interface PerformanceSummary {
  averageResponseTimeMs: number;
  averageRedirectHops: number;
  averageHtmlKb: number;
  pagesOver200Kb: number;
  pagesOver500Kb: number;
}

export interface TechnologySummary {
  detectedTechnologies: string[];
  analyticsTools: string[];
  dnsServers: string[];
  ipAddresses: string[];
  hasSpfRecord: boolean;
  hasDmarcRecord: boolean;
}

export interface PageTypeIssueSummary {
  pageType: string;
  pages: number;
  totalIssues: number;
  averageIssuesPerPage: number;
  criticalIssues: number;
}

export interface SiteAuditSummary {
  generatedAt: string;
  totalSitemapsProvided: number;
  totalSitemapsProcessed: number;
  totalUrlsDiscovered: number;
  totalUrlsAudited: number;
  crawlLimitReached: boolean;
  healthScore: number;
  orphanPages: number;
  overallScore: number;
  overallGrade: string;
  recommendationCount: number;
}

export interface SiteAuditResult {
  summary: SiteAuditSummary;
  pages: PageAudit[];
  issueBreakdown: IssueAggregate[];
  issueExamples: Record<string, string[]>;
  severityBreakdown: Record<IssueSeverity, number>;
  statusDistribution: Record<StatusBucket, number>;
  pageTypeDistribution: Record<string, number>;
  pageTypeIssueSummary: PageTypeIssueSummary[];
  folderDistribution: SegmentNode[];
  depthDistribution: SegmentNode[];
  schemaTypeDistribution: SegmentNode[];
  categoryScores: CategoryScore[];
  recommendations: Recommendation[];
  topProblemPages: ProblemPage[];
  passRates: PassRate[];
  socialSummary: SocialSummary;
  linkSummary: LinkSummary;
  contentSummary: ContentSummary;
  performanceSummary: PerformanceSummary;
  technologySummary: TechnologySummary;
  freeFeatureHighlights: string[];
  processedSitemaps: string[];
  failedSitemaps: SitemapCandidate[];
}

export type PageCheckStatus = "pass" | "warning" | "fail" | "info";

export type PageCheckCategory =
  | "crawl"
  | "indexability"
  | "metadata"
  | "content"
  | "links"
  | "schema"
  | "social"
  | "security"
  | "googlebot";

export interface PageAuditCheck {
  id: string;
  category: PageCheckCategory;
  label: string;
  status: PageCheckStatus;
  details: string;
  recommendation?: string;
}

export interface RobotsEvaluation {
  robotsTxtUrl: string;
  robotsTxtReachable: boolean;
  robotsTxtStatus?: number;
  blockedForGooglebot: boolean;
  matchedRule?: string;
}

export interface SinglePageIndexability {
  httpStatusIndexable: boolean;
  noindexMeta: boolean;
  noindexHeader: boolean;
  canonical: string;
  canonicalIsAbsolute: boolean;
  canonicalMatchesFinalUrl: boolean;
  robotsMeta: string;
  xRobotsTag: string;
  robotsTxtBlockedForGooglebot: boolean;
  indexable: boolean;
}

export interface SinglePageMetaSummary {
  title: string;
  titleLength: number;
  metaDescription: string;
  metaDescriptionLength: number;
  viewport: string;
  charset: string;
  lang: string;
  canonical: string;
  hasFavicon: boolean;
  hasManifest: boolean;
  hasAmpLink: boolean;
  hreflangLinks: number;
}

export interface SinglePageContentSummary {
  wordCount: number;
  sentenceCount: number;
  paragraphCount: number;
  averageWordsPerSentence: number;
  renderedTextRatio: number;
  htmlSizeBytes: number;
  textSizeBytes: number;
  images: number;
  imagesMissingAlt: number;
  headingCounts: HeadingCounts;
}

export interface SinglePageLinkSummary {
  totalLinks: number;
  internalLinks: number;
  externalLinks: number;
  externalFollowLinks: number;
  externalNofollowLinks: number;
  outgoingInternalUrls: string[];
  externalDomains: string[];
}

export interface SinglePageSchemaSummary {
  hasSchema: boolean;
  schemaBlocks: number;
  schemaTypes: string[];
  hasLocalBusinessSchema: boolean;
  jsonLdValidBlocks: number;
  jsonLdInvalidBlocks: number;
  jsonLdErrors: string[];
  microdataItemscopeCount: number;
}

export interface SinglePageSocialSummary {
  hasOpenGraph: boolean;
  hasTwitterCard: boolean;
  hasFacebookPixel: boolean;
  openGraphTags: Record<string, string>;
  twitterTags: Record<string, string>;
  socialLinks: Record<SocialPlatform, string[]>;
}

export interface SinglePageSecuritySummary {
  isHttps: boolean;
  strictTransportSecurity: string;
  contentSecurityPolicy: string;
  xFrameOptions: string;
  xContentTypeOptions: string;
  referrerPolicy: string;
  permissionsPolicy: string;
}

export interface SinglePageGooglebotComparison {
  fetched: boolean;
  error?: string;
  status: number;
  finalUrl: string;
  responseTimeMs: number;
  redirectCount: number;
  sameStatus: boolean;
  sameFinalUrl: boolean;
  htmlParityRatio: number;
  notes: string[];
}

export interface SinglePageSerpPreview {
  title: string;
  description: string;
  titleLength: number;
  descriptionLength: number;
  titleLikelyTruncated: boolean;
  descriptionLikelyTruncated: boolean;
}

export interface SinglePageAuditSummary {
  generatedAt: string;
  overallScore: number;
  overallGrade: string;
  passChecks: number;
  warningChecks: number;
  failChecks: number;
  infoChecks: number;
  totalChecks: number;
  issueCount: number;
}

export interface SinglePageAuditResult {
  summary: SinglePageAuditSummary;
  inputUrl: string;
  normalizedUrl: string;
  finalUrl: string;
  status: number;
  statusBucket: StatusBucket;
  pageType: string;
  responseTimeMs: number;
  redirectCount: number;
  redirects: RedirectHop[];
  isCompressed: boolean;
  contentType: string;
  robotsEvaluation: RobotsEvaluation;
  indexability: SinglePageIndexability;
  meta: SinglePageMetaSummary;
  content: SinglePageContentSummary;
  links: SinglePageLinkSummary;
  schema: SinglePageSchemaSummary;
  social: SinglePageSocialSummary;
  security: SinglePageSecuritySummary;
  serpPreview: SinglePageSerpPreview;
  googlebot: SinglePageGooglebotComparison;
  checks: PageAuditCheck[];
  prioritizedActions: string[];
  page: PageAudit;
}
