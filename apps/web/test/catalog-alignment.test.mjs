// @ts-check
/**
 * Automated anti-drift consistency tests between the authoritative Launch Kit catalog
 * (`skills/framino-launch/catalog.mjs`) and the `@framino/web` catalog, showcase, and routes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMPONENT_CATALOG, TEMPLATE_CATALOG } from '../../../skills/framino-launch/catalog.mjs';
import { createWebApp } from '../src/app.mjs';
import { loadConfig } from '../src/config.mjs';
import { getAllCatalogEntries, getCatalogEntry, getCatalogStats, getTemplateCatalogEntries } from '../src/catalog/skills-catalog.mjs';
import { getShowcaseEntries } from '../src/catalog/showcase.mjs';

const LEGACY_DRIFTED_SLUGS = Object.freeze([
  'kicker-headline-split',
  'kinetic-chapter-card',
  'quote-callout-stage',
  'word-by-word-caption',
  'changelog-release-title',
  'terminal-command-demo',
  'split-screen-before-after',
  'feature-spotlight-zoom',
  'code-diff-walkthrough',
  'notification-stack-beat',
  'workspace-panel-tour',
  'comparison-bar-chart',
  'cost-breakdown-ledger',
  'timeline-milestone-rail',
  'kpi-trio-row',
  'sage-wipe-cut',
  'editorial-iris-mask',
  'frame-slide-push',
  'film-flash-dissolve',
  'logo-lockup-grid',
  'brand-palette-ribbon',
  'outro-endplate-credits',
  'install-command-outro',
  'launch-offer-closing',
]);

test('web catalog matches skills/framino-launch/catalog.mjs 100% across all 30 components and 5 templates', () => {
  const webEntries = getAllCatalogEntries();
  const stats = getCatalogStats();

  assert.equal(COMPONENT_CATALOG.length, 30);
  assert.equal(webEntries.length, COMPONENT_CATALOG.length);
  assert.equal(stats.totalComponents, 30);
  assert.equal(stats.liveFreeCount, 5);
  assert.equal(stats.paidCatalogCount, 25);

  const webBySlug = new Map(webEntries.map((entry) => [entry.slug, entry]));
  assert.equal(webBySlug.size, 30, 'Web catalog slugs must be unique');

  for (const def of COMPONENT_CATALOG) {
    const entry = webBySlug.get(def.id);
    assert.ok(entry, `Web catalog missing authoritative component slug: ${def.id}`);
    assert.equal(entry.category, def.category, `Category mismatch for ${def.id}`);
    assert.equal(entry.access, def.access, `Access tier mismatch for ${def.id}`);
    assert.equal(
      entry.availability,
      def.access === 'free' ? 'live' : 'private-release',
      `Availability mismatch for ${def.id}`,
    );
    assert.equal(entry.duration, def.duration, `Duration mismatch for ${def.id}`);
    assert.deepEqual([...entry.aspectRatios], [...def.aspectRatios], `Aspect ratios mismatch for ${def.id}`);
    assert.equal(entry.engine, def.engine, `Engine mismatch for ${def.id}`);
    assert.equal(entry.editable, def.editable, `Editable flag mismatch for ${def.id}`);
    assert.equal(entry.version, def.version, `Version mismatch for ${def.id}`);
    assert.equal(entry.description, def.description, `Description mismatch for ${def.id}`);
    assert.equal(entry.overlayCapable, Boolean(def.composable?.overlay), `Overlay flag mismatch for ${def.id}`);

    const expectedPropNames = Object.keys(def.props).sort();
    const actualPropNames = entry.propSpecs.map((spec) => spec.name).sort();
    assert.deepEqual(actualPropNames, expectedPropNames, `Prop schema mismatch for ${def.id}`);

    if (def.access === 'paid') {
      assert.match(entry.installCommand, /install-kit\.mjs/, `Paid install command for ${def.id} must use verified install-kit.mjs`);
      assert.ok(!entry.installCommand.includes('openfilm skill add'), `Paid install command for ${def.id} must not instruct unverified openfilm skill add`);
    }
  }

  for (const oldSlug of LEGACY_DRIFTED_SLUGS) {
    assert.equal(webBySlug.has(oldSlug), false, `Legacy drifted slug must not exist in catalog: ${oldSlug}`);
    assert.equal(getCatalogEntry(oldSlug), null, `getCatalogEntry must not resolve legacy slug: ${oldSlug}`);
  }

  const webTemplates = getTemplateCatalogEntries();
  assert.equal(webTemplates.length, TEMPLATE_CATALOG.length);
  assert.deepEqual(
    webTemplates.map((t) => ({ id: t.id, access: t.access, duration: t.duration, aspectRatios: [...t.aspectRatios], componentIds: [...t.componentIds] })),
    TEMPLATE_CATALOG.map((t) => ({ id: t.id, access: t.access, duration: t.duration, aspectRatios: [...t.aspectRatios], componentIds: [...t.componentIds] })),
  );
});

test('every component slug referenced in showcase.mjs resolves to an authoritative catalog entry', () => {
  const authoritativeIds = new Set(COMPONENT_CATALOG.map((c) => c.id));
  const slots = getShowcaseEntries();
  assert.equal(slots.length, 10);

  for (const slot of slots) {
    assert.ok(slot.componentsUsed.length > 0, `Showcase slot ${slot.id} should list componentsUsed`);
    for (const slug of slot.componentsUsed) {
      assert.ok(authoritativeIds.has(slug), `Showcase slot ${slot.id} references drifted or unknown slug: ${slug}`);
      assert.ok(getCatalogEntry(slug), `Showcase slot ${slot.id} slug ${slug} failed getCatalogEntry lookup`);
    }
  }
});

test('SSR detail routes and preview boundaries work for all 30 authoritative slugs and reject drifted slugs', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'framino-catalog-align-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));

  const config = loadConfig({
    PORT: '0',
    HOST: '127.0.0.1',
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'disabled',
    FRAMINO_DATA_DIR: dataDir,
  });
  const app = createWebApp({ config });
  const server = createServer((req, res) => { void app.handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  for (const def of COMPONENT_CATALOG) {
    const pageRes = await fetch(`${baseUrl}/skills/${encodeURIComponent(def.id)}`);
    assert.equal(pageRes.status, 200, `Expected 200 for /skills/${def.id}`);
    const html = await pageRes.text();
    assert.ok(html.includes(def.id), `/skills/${def.id} HTML should reference slug`);
    assert.ok(!html.includes('[object Object]'), `/skills/${def.id} rendered raw [object Object] in prop defaults`);

    const previewRes = await fetch(`${baseUrl}/api/skills/${encodeURIComponent(def.id)}/preview`);
    if (def.access === 'free') {
      assert.equal(previewRes.status, 200, `Expected 200 preview for free component ${def.id}`);
      assert.match(await previewRes.text(), /window\.film/);
    } else {
      assert.equal(previewRes.status, 403, `Expected 403 fail-closed preview for paid component ${def.id}`);
      const body = await previewRes.json();
      assert.equal(body.code, 'paid_component_private');
    }
  }

  // Confirm legacy drifted slugs return 404 on detail and API endpoints.
  for (const oldSlug of ['terminal-command-demo', 'kicker-headline-split', 'sage-wipe-cut', 'install-command-outro']) {
    const res = await fetch(`${baseUrl}/skills/${encodeURIComponent(oldSlug)}`);
    assert.equal(res.status, 404, `Legacy drifted slug ${oldSlug} should return 404`);
  }

  // Confirm boolean prop editing works cleanly on live free preview.
  const boolPreview = await fetch(`${baseUrl}/api/skills/title-reveal/preview?ratio=16:9&prop_showGrid=false&prop_align=center`);
  assert.equal(boolPreview.status, 200);
  assert.match(await boolPreview.text(), /"showGrid":false/);
});
