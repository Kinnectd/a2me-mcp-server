import { describe, it, expect } from 'vitest';
import {
  WIDGETS,
  widgetAssetOrigin,
  widgetHtml,
  widgetResourceMeta,
} from '../../src/widgets/registry.js';

// ChatGPT renders a widget template inside a sandboxed iframe whose CSP refuses any origin
// the resource does not declare. Every origin the template loads assets from must be in
// the resource's CSP allowlist, or ChatGPT shows an empty card.
describe('widget resource CSP', () => {
  it.each(WIDGETS.map((w) => [w.asset, w] as const))('%s allows the origin its assets load from', (_asset, w) => {
    const meta = widgetResourceMeta(w) as {
      'openai/widgetCSP': { connect_domains: string[]; resource_domains: string[] };
      ui: { csp: { connectDomains: string[]; resourceDomains: string[] } };
      'openai/outputTemplate': string;
    };
    const assetOrigins = [...widgetHtml(w).matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => new URL(m[1]!).origin);

    expect(assetOrigins.length).toBeGreaterThan(0);
    for (const origin of assetOrigins) {
      expect(meta['openai/widgetCSP'].resource_domains).toContain(origin);
      expect(meta.ui.csp.resourceDomains).toContain(origin);
    }
    expect(meta['openai/widgetCSP'].connect_domains).toEqual([]);
    expect(meta['openai/outputTemplate']).toBe(w.templateUri);
  });

  it('declares a bare origin, not a path', () => {
    expect(widgetAssetOrigin()).toMatch(/^https?:\/\/[^/]+$/);
  });
});
