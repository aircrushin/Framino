// @ts-check
/**
 * Internationalization (en / zh-CN / ja) unit and SSR integration tests for @framino/web.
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
import { CATEGORY_LABELS, SKILL_PACKAGES } from '../src/catalog/skills-catalog.mjs';
import { getShowcaseEntries } from '../src/catalog/showcase.mjs';
import {
  ALL_MESSAGES,
  buildLocaleCookie,
  buildLocaleUrl,
  CATEGORY_COPY,
  COMPONENT_COPY,
  LANG_COOKIE_NAME,
  normalizeLocale,
  parseAcceptLanguage,
  resolveRequestLocale,
  SHOWCASE_COPY,
  SKILL_PACKAGE_COPY,
  SUPPORTED_LOCALES,
  TEMPLATE_COPY,
} from '../src/i18n/index.mjs';

/** @param {Record<string, string>} [envOverrides] */
async function startI18nServer(envOverrides = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'framino-web-i18n-'));
  const config = loadConfig({
    PORT: '0',
    HOST: '127.0.0.1',
    FRAMINO_PUBLIC_URL: 'https://framino-three.vercel.app',
    FRAMINO_PAYMENT_MODE: 'disabled',
    FRAMINO_DATA_DIR: dataDir,
    ...envOverrides,
  });
  const app = createWebApp({ config });
  const server = createServer((req, res) => {
    void app.handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/**
 * Recursively collect every leaf path in a nested dictionary object.
 * @param {unknown} obj
 * @param {string} [prefix]
 * @returns {string[]}
 */
function collectLeafKeys(obj, prefix = '') {
  if (Array.isArray(obj)) {
    return obj.flatMap((item, idx) => collectLeafKeys(item, `${prefix}[${idx}]`));
  }
  if (obj && typeof obj === 'object') {
    return Object.keys(obj)
      .sort()
      .flatMap((key) => collectLeafKeys(/** @type {Record<string, unknown>} */ (obj)[key], prefix ? `${prefix}.${key}` : key));
  }
  return [prefix];
}

/**
 * Resolve a dot/index path inside a nested dictionary.
 * @param {unknown} obj
 * @param {string} path
 */
function getByPath(obj, path) {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  /** @type {any} */
  let cur = obj;
  for (const part of parts) cur = cur?.[part];
  return cur;
}

test('locale normalization handles canonical tags, aliases, and invalid fallbacks', () => {
  assert.equal(normalizeLocale('en'), 'en');
  assert.equal(normalizeLocale('en-US'), 'en');
  assert.equal(normalizeLocale('EN_gb'), 'en');
  assert.equal(normalizeLocale('zh-CN'), 'zh-CN');
  assert.equal(normalizeLocale('zh'), 'zh-CN');
  assert.equal(normalizeLocale('zh-Hans-SG'), 'zh-CN');
  assert.equal(normalizeLocale('cn'), 'zh-CN');
  assert.equal(normalizeLocale('ja'), 'ja');
  assert.equal(normalizeLocale('ja-JP'), 'ja');
  assert.equal(normalizeLocale('jp'), 'ja');
  assert.equal(normalizeLocale('fr-FR'), null);
  assert.equal(normalizeLocale('invalid'), null);
  assert.equal(normalizeLocale(''), null);
  assert.equal(normalizeLocale(null), null);
});

test('Accept-Language negotiation respects q-weights and falls back cleanly', () => {
  assert.equal(parseAcceptLanguage('zh-CN,zh;q=0.9,en;q=0.8'), 'zh-CN');
  assert.equal(parseAcceptLanguage('ja-JP,ja;q=0.9,en-US;q=0.8'), 'ja');
  assert.equal(parseAcceptLanguage('fr-FR,fr;q=0.9,ja;q=0.7,zh-CN;q=0.6'), 'ja');
  assert.equal(parseAcceptLanguage('en-US;q=0.5,zh-Hans;q=0.9'), 'zh-CN');
  assert.equal(parseAcceptLanguage('ja;q=0,zh-CN;q=0.8'), 'zh-CN');
  assert.equal(parseAcceptLanguage('de-DE,fr-FR;q=0.9'), null);
  assert.equal(parseAcceptLanguage(undefined), null);
});

test('resolveRequestLocale enforces ?lang > cookie > Accept-Language > default en priority', () => {
  const makeUrl = (search = '') => new URL(`https://framino-three.vercel.app/skills${search}`);

  // 1. Query param wins over cookie & Accept-Language and requests Set-Cookie
  assert.deepEqual(
    resolveRequestLocale(
      { headers: { cookie: `${LANG_COOKIE_NAME}=zh-CN`, 'accept-language': 'en-US' } },
      makeUrl('?lang=jp'),
    ),
    { locale: 'ja', source: 'query', shouldSetCookie: true },
  );

  // 2. Invalid query param falls through to cookie
  assert.deepEqual(
    resolveRequestLocale(
      { headers: { cookie: `${LANG_COOKIE_NAME}=zh-CN`, 'accept-language': 'ja' } },
      makeUrl('?lang=klingon'),
    ),
    { locale: 'zh-CN', source: 'cookie', shouldSetCookie: false },
  );

  // 3. Cookie wins over Accept-Language
  assert.deepEqual(
    resolveRequestLocale(
      { headers: { cookie: `${LANG_COOKIE_NAME}=ja`, 'accept-language': 'zh-CN,zh;q=0.9' } },
      makeUrl(''),
    ),
    { locale: 'ja', source: 'cookie', shouldSetCookie: false },
  );

  // 4. Malformed cookie encoding falls through safely to Accept-Language
  assert.deepEqual(
    resolveRequestLocale(
      { headers: { cookie: `${LANG_COOKIE_NAME}=%E0%A4%A`, 'accept-language': 'zh-CN,zh;q=0.9' } },
      makeUrl(''),
    ),
    { locale: 'zh-CN', source: 'header', shouldSetCookie: false },
  );

  // 5. Unsupported Accept-Language falls back to default en
  assert.deepEqual(
    resolveRequestLocale({ headers: { 'accept-language': 'es-ES,de;q=0.8' } }, makeUrl('')),
    { locale: 'en', source: 'default', shouldSetCookie: false },
  );
});

test('buildLocaleUrl preserves path and existing query params while replacing lang', () => {
  const params = new URLSearchParams('category=typography&access=free&q=title&lang=en');
  assert.equal(
    buildLocaleUrl('/skills', params, 'zh-CN'),
    '/skills?category=typography&access=free&q=title&lang=zh-CN',
  );
  assert.equal(buildLocaleUrl('/', null, 'ja'), '/?lang=ja');
  assert.equal(
    buildLocaleCookie('zh-CN', { secure: true }),
    'framino_lang=zh-CN; Path=/; SameSite=Lax; Max-Age=31536000; Secure',
  );
});

test('en / zh-CN / ja UI dictionaries have 100% key parity and non-empty string leaves', () => {
  const enKeys = collectLeafKeys(ALL_MESSAGES.en);
  assert.ok(enKeys.length > 150, `Expected comprehensive UI dictionary, got ${enKeys.length} keys`);

  for (const locale of SUPPORTED_LOCALES) {
    const dict = ALL_MESSAGES[locale];
    const keys = collectLeafKeys(dict);
    assert.deepEqual(keys, enKeys, `Dictionary key mismatch for locale ${locale}`);
    for (const key of keys) {
      const val = getByPath(dict, key);
      assert.equal(typeof val, 'string', `Expected string at ${locale}.${key}`);
      assert.ok(val.trim().length > 0, `Empty translation string at ${locale}.${key}`);
    }
  }
});

test('all 30 components, 5 templates, 6 categories, 3 packages, and 10 showcase films have complete trilingual copy', () => {
  assert.equal(COMPONENT_CATALOG.length, 30);
  assert.equal(Object.keys(COMPONENT_COPY).length, 30);
  for (const comp of COMPONENT_CATALOG) {
    const entry = COMPONENT_COPY[comp.id];
    assert.ok(entry, `Missing COMPONENT_COPY for ${comp.id}`);
    for (const locale of SUPPORTED_LOCALES) {
      assert.ok(entry[locale]?.name?.trim(), `Missing ${locale} name for component ${comp.id}`);
      assert.ok(entry[locale]?.description?.trim(), `Missing ${locale} description for component ${comp.id}`);
    }
  }

  assert.equal(TEMPLATE_CATALOG.length, 5);
  assert.equal(Object.keys(TEMPLATE_COPY).length, 5);
  for (const tpl of TEMPLATE_CATALOG) {
    const entry = TEMPLATE_COPY[tpl.id];
    assert.ok(entry, `Missing TEMPLATE_COPY for ${tpl.id}`);
    for (const locale of SUPPORTED_LOCALES) {
      assert.ok(entry[locale]?.name?.trim(), `Missing ${locale} name for template ${tpl.id}`);
      assert.ok(entry[locale]?.description?.trim(), `Missing ${locale} description for template ${tpl.id}`);
    }
  }

  for (const cat of Object.keys(CATEGORY_LABELS)) {
    const entry = CATEGORY_COPY[cat];
    assert.ok(entry, `Missing CATEGORY_COPY for ${cat}`);
    for (const locale of SUPPORTED_LOCALES) {
      assert.ok(entry[locale]?.trim(), `Missing ${locale} label for category ${cat}`);
    }
  }

  for (const pkg of SKILL_PACKAGES) {
    const entry = SKILL_PACKAGE_COPY[pkg.id];
    assert.ok(entry, `Missing SKILL_PACKAGE_COPY for ${pkg.id}`);
    for (const locale of SUPPORTED_LOCALES) {
      assert.ok(entry[locale]?.name?.trim(), `Missing ${locale} name for package ${pkg.id}`);
      assert.ok(entry[locale]?.summary?.trim(), `Missing ${locale} summary for package ${pkg.id}`);
    }
  }

  const showcaseEntries = getShowcaseEntries({ verifyDiskOnly: true });
  assert.equal(showcaseEntries.length, 10);
  assert.equal(Object.keys(SHOWCASE_COPY).length, 10);
  for (const film of showcaseEntries) {
    const entry = SHOWCASE_COPY[film.id];
    assert.ok(entry, `Missing SHOWCASE_COPY for ${film.id}`);
    for (const locale of SUPPORTED_LOCALES) {
      assert.ok(entry[locale]?.title?.trim(), `Missing ${locale} title for showcase ${film.id}`);
      assert.ok(entry[locale]?.category?.trim(), `Missing ${locale} category for showcase ${film.id}`);
      assert.ok(entry[locale]?.summary?.trim(), `Missing ${locale} summary for showcase ${film.id}`);
      assert.ok(entry[locale]?.productionNotes?.trim(), `Missing ${locale} productionNotes for showcase ${film.id}`);
      assert.ok(entry[locale]?.renderCostLabel?.trim(), `Missing ${locale} renderCostLabel for showcase ${film.id}`);
    }
  }
});

test('core SSR routes render 200 in en / zh-CN / ja with Vary, Set-Cookie, hreflang, switcher, and zero openfilm.dev', async () => {
  const srv = await startI18nServer();
  try {
    const routes = [
      {
        path: '/',
        expectedTitle: {
          en: 'Framino — The Agent-Native Video Creation Toolkit',
          'zh-CN': 'Framino — Agent 原生视频创作工具链',
          ja: 'Framino — エージェントネイティブ動画制作ツールキット',
        },
      },
      {
        path: '/skills',
        expectedTitle: {
          en: 'Skills &amp; Motion Components Catalog | Framino',
          'zh-CN': '组件与模板目录 | Framino',
          ja: 'コンポーネント &amp; テンプレート一覧 | Framino',
        },
      },
      {
        path: '/skills/title-reveal',
        expectedTitle: {
          en: 'Title Reveal (Typography) | Framino Skills',
          'zh-CN': '标题遮罩显现（排版标题） | Framino 组件库',
          ja: 'タイトルリビール（タイポグラフィ） | Framino スキル',
        },
      },
      {
        path: '/skills/command-palette-demo',
        expectedTitle: {
          en: 'Command Palette Demo (Product UI) | Framino Skills',
          'zh-CN': '命令面板交互演示（产品界面） | Framino 组件库',
          ja: 'コマンドパレットデモ（プロダクト UI） | Framino スキル',
        },
      },
      {
        path: '/showcase',
        expectedTitle: {
          en: 'Showcase: Real Rendered Films | Framino',
          'zh-CN': '实机样片展示 | Framino',
          ja: 'ショーケース：実機レンダリング映像 | Framino',
        },
      },
      {
        path: '/pricing',
        expectedTitle: {
          en: 'Pricing: Free &amp; $29 Launch Kit | Framino',
          'zh-CN': '定价：免费开源与 $29 Launch Kit | Framino',
          ja: '料金：無料 &amp; $29 Launch Kit | Framino',
        },
      },
      {
        path: '/docs',
        expectedTitle: {
          en: 'Docs: Codex, Claude Code &amp; Offline Install | Framino',
          'zh-CN': '文档：Codex、Claude Code 与离线安装指南 | Framino',
          ja: 'ドキュメント：Codex / Claude Code・オフライン導入 | Framino',
        },
      },
    ];

    for (const route of routes) {
      for (const locale of SUPPORTED_LOCALES) {
        const res = await fetch(`${srv.baseUrl}${route.path}?lang=${encodeURIComponent(locale)}`);
        assert.equal(res.status, 200, `${route.path}?lang=${locale} should return 200`);
        const vary = (res.headers.get('vary') ?? '').toLowerCase();
        assert.ok(vary.includes('accept-language') && vary.includes('cookie'), `Missing Vary header on ${route.path}`);
        const setCookie = res.headers.get('set-cookie') ?? '';
        assert.match(setCookie, new RegExp(`framino_lang=${locale}`), `Missing Set-Cookie on ${route.path}?lang=${locale}`);
        assert.ok(setCookie.includes('Path=/'));
        assert.match(setCookie, /SameSite=Lax/);
        assert.match(setCookie, /Max-Age=31536000/);

        const html = await res.text();
        assert.ok(html.includes(`<html lang="${locale}">`), `Missing <html lang="${locale}"> on ${route.path}`);
        assert.ok(html.includes(`<title>${route.expectedTitle[locale]}</title>`), `Unexpected title on ${route.path} (${locale})`);
        assert.ok(html.includes('hreflang="en"'));
        assert.ok(html.includes('hreflang="zh-CN"'));
        assert.ok(html.includes('hreflang="ja"'));
        assert.ok(html.includes('hreflang="x-default"'));
        assert.ok(html.includes('data-lang-switcher="desktop"'));
        assert.ok(html.includes('data-lang-switcher="mobile"'));
        assert.ok(!html.toLowerCase().includes('openfilm.dev'), `${route.path} (${locale}) must not reference openfilm.dev`);
      }
    }

    // Cookie persistence across pages without ?lang=
    const zhViaCookie = await fetch(`${srv.baseUrl}/pricing`, {
      headers: { Cookie: 'framino_lang=zh-CN', 'Accept-Language': 'en-US' },
    });
    assert.equal(zhViaCookie.status, 200);
    assert.equal(zhViaCookie.headers.get('set-cookie'), null);
    const zhHtml = await zhViaCookie.text();
    assert.ok(zhHtml.includes('<html lang="zh-CN">'));
    assert.ok(zhHtml.includes('两档方案，一次买断，永久离线可用。'));

    // Accept-Language header detection
    const jaViaHeader = await fetch(`${srv.baseUrl}/showcase`, {
      headers: { 'Accept-Language': 'ja-JP,ja;q=0.9,en;q=0.5' },
    });
    assert.equal(jaViaHeader.status, 200);
    const jaHtml = await jaViaHeader.text();
    assert.ok(jaHtml.includes('<html lang="ja">'));
    assert.ok(jaHtml.includes('検証済み実機レンダー'));

    // Query parameter alias (?lang=zh, ?lang=jp) and preserved search params in switcher links
    const aliasRes = await fetch(`${srv.baseUrl}/skills?category=typography&lang=zh`);
    assert.equal(aliasRes.status, 200);
    assert.match(aliasRes.headers.get('set-cookie') ?? '', /framino_lang=zh-CN/);
    const aliasHtml = await aliasRes.text();
    assert.ok(aliasHtml.includes('<html lang="zh-CN">'));
    assert.ok(aliasHtml.includes('href="/skills?category=typography&amp;lang=ja"'));
    assert.ok(aliasHtml.includes('SaaS 产品发布短片'));

    // /account and /launch and 404 localize properly too
    const accJa = await fetch(`${srv.baseUrl}/account?lang=ja`);
    assert.equal(accJa.status, 200);
    assert.ok((await accJa.text()).includes('購入者アカウント &amp; プライベートダウンロード'));

    const launchZh = await fetch(`${srv.baseUrl}/launch?lang=zh-CN`);
    assert.equal(launchZh.status, 200);
    assert.ok((await launchZh.text()).includes('发布渠道素材包与漏斗遥测'));

    const notFoundJa = await fetch(`${srv.baseUrl}/does-not-exist?lang=ja`);
    assert.equal(notFoundJa.status, 404);
    assert.ok((await notFoundJa.text()).includes('ページが見つかりません'));
  } finally {
    await srv.close();
  }
});
