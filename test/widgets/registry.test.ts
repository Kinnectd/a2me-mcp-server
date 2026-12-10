import { describe, it, expect } from 'vitest';
import {
  WIDGETS,
  widgetAssetOrigin,
  widgetHtml,
  widgetResourceMeta,
  widgetResourceDomains,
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

  it('allows the media origins member photos are served from', () => {
    for (const w of WIDGETS) {
      const meta = widgetResourceMeta(w) as {
        'openai/widgetCSP': { resource_domains: string[] };
        ui: { csp: { resourceDomains: string[] } };
      };
      for (const photo of ['https://cdn.a2me.app/u/1.jpg', 'https://storage.googleapis.com/bucket/a.jpg']) {
        const origin = new URL(photo).origin;
        expect(meta['openai/widgetCSP'].resource_domains).toContain(origin);
        expect(meta.ui.csp.resourceDomains).toContain(origin);
      }
    }
    expect(new Set(widgetResourceDomains()).size).toBe(widgetResourceDomains().length);
  });

  it('declares a bare origin, not a path', () => {
    expect(widgetAssetOrigin()).toMatch(/^https?:\/\/[^/]+$/);
  });
});
