// Release engineering only. The input is a maintainer-controlled pack, not a customer download.
import { copyFile, lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTemplate, catalog, loadPrivatePack, renderPage, templateCatalog } from './motion.mjs';
import { KIT_VERSION, SCHEMA_VERSION, ASPECT_RATIOS } from './schema.mjs';
import { privateDestination } from './kit-paths.mjs';

const [entry, output] = process.argv.slice(2);
if (!entry || !output || basename(entry) !== 'index.mjs') throw new Error('Usage: stage-kit.mjs <trusted-pack/index.mjs> <private-artifacts-root>');
const source = dirname(await realpath(entry));
const repo = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
if (source === repo || source.startsWith(repo + sep)) throw new Error('Keep the private pack outside the checkout.');
const target = privateDestination(resolve(output, 'launch-kit', '1.0.0'));
if (existsSync(target)) throw new Error('Release already exists. Use a fresh private artifacts root.');
const files = ['index.mjs', 'templates.mjs', ...['typography', 'product', 'data', 'transitions', 'branding', 'cta'].map(name => `components/${name}.mjs`)];
await mkdir(dirname(target), { recursive: true, mode: 0o700 });
const staging = await mkdtemp(join(dirname(target), '.staging-'));
try {
  await mkdir(join(staging, 'components'));
  for (const file of files) {
    const path = join(source, file);
    if (!(await lstat(path)).isFile() || await realpath(path) !== path) throw new Error('Expected a regular pack file: ' + file);
    await copyFile(path, join(staging, file));
  }
  const status = await loadPrivatePack(join(staging, 'index.mjs'));
  const paid = catalog.filter(def => def.access === 'paid');
  const templates = templateCatalog.filter(def => def.access === 'paid');
  if (status.packVersion !== KIT_VERSION || status.schemaVersion !== SCHEMA_VERSION || status.componentsLoaded !== paid.length || status.templatesLoaded !== templates.length) throw new Error('Incomplete or incompatible Launch Kit');
  const pages = paid.map(def => ({ ...def, landscape: renderPage({ id: def.id, aspectRatio: '16:9' }), portrait: renderPage({ id: def.id, aspectRatio: '9:16' }) }));
  for (const { id } of templates) for (const aspectRatio of ASPECT_RATIOS) {
    const { scenes, overlays } = buildTemplate(id, { aspectRatio, product: 'Preview' });
    for (const scene of [...scenes, ...overlays.map(o => o.scene)]) {
      const text = renderPage(scene);
      if (scene.access === 'paid') {
        const page = pages.find(p => p.id === scene.id);
        const skeleton = html => html.replace(/(<script id="scene-data" type="application\/json">)[^<]+/, '$1');
        if (!page || skeleton(text) !== skeleton(aspectRatio === '16:9' ? page.landscape : page.portrait)) throw new Error('Scene is not parameter-editable: ' + scene.id);
      }
    }
  }
  await writeFile(join(staging, 'studio-pages.json'), JSON.stringify({ schemaVersion: SCHEMA_VERSION, packVersion: KIT_VERSION, pages, templates: templates.map(t => t.id) }));
  await writeFile(join(staging, 'SKILL.md'), `---\nname: framino-launch-kit\ndescription: Use installed Launch Kit scenes and templates with the Framino Launch CLI.\n---\n\nUse the public framino-launch workflow. After verifying and installing this release, run node skills/framino-launch/launch.mjs templates to list installed templates. Use create with --template and a new output directory. Keep the installed kit and license private.\n`);
  await rename(staging, target);
  console.log(`Staged launch-kit@1.0.0, pack ${KIT_VERSION}: ${pages.length} paid components, ${templates.length} paid templates.`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
