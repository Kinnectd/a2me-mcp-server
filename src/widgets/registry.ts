import { config } from '../config.js';

/**
 * ChatGPT Apps SDK widgets. Each widget is a React bundle (built by
 * `widgets/build-widgets.mts` into `dist-widgets/<asset>.js|.css`) that renders a
 * tool's `structuredContent`. A tool opts into a widget by carrying the
 * `openai/outputTemplate` pointer in its `_meta`; ChatGPT then fetches the matching
 * `ui://` resource and renders it in an iframe.
 *
 * Assets are served by our own server (see http-server static route), so the HTML
 * wrapper references absolute `${MCP_PUBLIC_URL}/widgets/...` URLs. The wrapper is
 * generated at read time (not build time) so one build works across dev/prod.
 */
export interface WidgetDef {
  /** The MCP tool this widget renders for. */
  toolName: string;
  /** Built asset base name in dist-widgets/ (`<asset>.js`, `<asset>.css`). */
  asset: string;
  /** `ui://` template URI referenced by the tool's outputTemplate + the resource. */
  templateUri: string;
  title: string;
  /** Status strings ChatGPT shows while the tool runs / after it finishes. */
  invoking: string;
  invoked: string;
}

export const WIDGETS: WidgetDef[] = [
  {
    toolName: 'get_upcoming_family_dates',
    asset: 'upcoming-dates',
    templateUri: 'ui://widget/upcoming-dates.html',
    title: 'Upcoming family dates',
    invoking: 'Checking upcoming family dates',
    invoked: 'Here are the upcoming dates',
  },
  {
    toolName: 'get_family_members',
    asset: 'family-members',
    templateUri: 'ui://widget/family-members.html',
    title: 'Your family',
    invoking: 'Gathering your family',
    invoked: 'Here is your family',
  },
  {
    toolName: 'get_person_profile',
    asset: 'person-profile',
    templateUri: 'ui://widget/person-profile.html',
    title: 'Family member',
    invoking: 'Looking them up',
    invoked: 'Here they are',
  },
  {
    toolName: 'get_recent_family_activity',
    asset: 'recent-activity',
    templateUri: 'ui://widget/recent-activity.html',
    title: 'Recent family activity',
    invoking: 'Catching up on activity',
    invoked: "Here's what's new",
  },
];

const byTool = new Map(WIDGETS.map((w) => [w.toolName, w]));
const byUri = new Map(WIDGETS.map((w) => [w.templateUri, w]));

export function widgetForTool(toolName: string): WidgetDef | undefined {
  return byTool.get(toolName);
}

export function widgetForUri(uri: string): WidgetDef | undefined {
  return byUri.get(uri);
}

/** ChatGPT-specific tool `_meta` linking the tool to its rendered widget. */
export function widgetToolMeta(w: WidgetDef): Record<string, unknown> {
  return {
    'openai/outputTemplate': w.templateUri,
    'openai/toolInvocation/invoking': w.invoking,
    'openai/toolInvocation/invoked': w.invoked,
    'openai/widgetAccessible': true,
  };
}

/**
 * Origin the widget bundle and styles are served from (this server's public URL).
 * ChatGPT sandboxes widget iframes with a CSP that blocks every external origin the
 * resource does not declare, so without this the template loads but its script and
 * stylesheet are refused and ChatGPT shows an empty card.
 */
export function widgetAssetOrigin(): string {
  return new URL(config.mcpPublicUrl).origin;
}

/**
 * Every origin a widget may load from: this server (bundle + styles) plus the media
 * origins member photos are served from. Normalised to bare origins and de-duplicated.
 */
export function widgetResourceDomains(): string[] {
  const origins = [widgetAssetOrigin()];
  for (const o of config.widgetImageOrigins) {
    try {
      origins.push(new URL(o).origin);
    } catch {
      // Ignore a malformed entry rather than failing every widget.
    }
  }
  return [...new Set(origins)];
}

/**
 * Resource-level `_meta` for a widget template: the tool linkage plus the CSP
 * allowlist. Widgets only render `window.openai.toolOutput`, so they need no network
 * access (`connect_domains` stays empty); they load their own bundle and member photos.
 * `openai/widgetCSP` is the Apps SDK key; `ui.csp` is the MCP Apps equivalent.
 */
export function widgetResourceMeta(w: WidgetDef): Record<string, unknown> {
  const resourceDomains = widgetResourceDomains();
  return {
    ...widgetToolMeta(w),
    'openai/widgetCSP': { connect_domains: [], resource_domains: resourceDomains },
    'openai/widgetDescription': w.title,
    ui: { csp: { connectDomains: [], resourceDomains } },
  };
}

/** The MIME type ChatGPT expects for renderable Apps SDK widget markup. */
export const WIDGET_MIME_TYPE = 'text/html+skybridge';

/**
 * The `text/html+skybridge` document ChatGPT loads in the widget iframe. It pulls the
 * built bundle + styles from this server; the widget then reads `window.openai.toolOutput`
 * (the tool's structuredContent) and renders. `?v=` busts the CDN/iframe cache per release.
 */
export function widgetHtml(w: WidgetDef): string {
  const base = config.mcpPublicUrl.replace(/\/+$/, '');
  const v = encodeURIComponent(config.serverVersion);
  return [
    '<!doctype html>',
    '<html>',
    '<head><meta charset="utf-8" />',
    `<link rel="stylesheet" href="${base}/widgets/${w.asset}.css?v=${v}" />`,
    '</head>',
    '<body>',
    '<div id="root"></div>',
    `<script type="module" src="${base}/widgets/${w.asset}.js?v=${v}"></script>`,
    '</body>',
    '</html>',
  ].join('\n');
}
