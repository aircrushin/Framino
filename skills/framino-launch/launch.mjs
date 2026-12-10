import { mkdir, writeFile, copyFile, stat } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  registry,
  catalog,
  templateCatalog,
  CATEGORY_COUNTS,
  VIEWPORTS,
  normalizeScene,
  renderPage,
  buildTemplate,
  loadPrivatePack,
  hasTemplate,
  hasRenderer,
  getPrivatePackStatus,
  listCatalog,
} from './motion.mjs';
import { planRoutes } from './router.mjs';
import { filmHtml, readFilmFile, assertStable } from '../../packages/framino-production/src/film.mjs';

const RASTER_EXTS = ['.png', '.jpg', '.jpeg', '.webp'];

async function validateLocalImage(filePath, label) {
  if (!filePath) return '';
  const extension = extname(filePath).toLowerCase();
  if (!RASTER_EXTS.includes(extension) || !(await stat(filePath)).isFile()) {
    throw new Error(`${label} must be a local PNG, JPEG or WebP file`);
  }
  return extension;
}

export async function createLaunchProject(
  target,
  {
    template = 'saas-product-launch',
    product = 'Framino',
    aspectRatio = '16:9',
    screenshot,
    accentColor = '#64836D',
    background,
    packPath,
  } = {},
) {
  if (typeof target !== 'string' || !target.trim()) {
    throw new Error('A new project directory is required');
  }
  const resolvedPack = packPath ?? process.env.FRAMINO_LAUNCH_PACK;
  if (resolvedPack) {
    await loadPrivatePack(resolvedPack);
  }

  const root = resolve(target);
  const extension = await validateLocalImage(screenshot, 'Screenshot');
  const image = screenshot ? 'assets/product' + extension : '';

  const built = buildTemplate(template, {
    product,
    aspectRatio,
    screenshot: image,
    accentColor,
    background,
  });

  const { scenes, overlays } = built;
  let cursor = 0;
  const videoClips = scenes.map((scene, index) => {
    const id = 'sh' + String(index + 1).padStart(2, '0');
    const clip = {
      src: 'scenes/' + id + '.html',
      id,
      at: cursor,
      time: [0, scene.duration],
      attrs: {
        'data-shot-id': id,
        'data-framino-motion': scene.id,
        'data-framino-motion-version': scene.version,
        'data-framino-test': 'true',
      },
    };
    cursor = Math.round((cursor + scene.duration) * 1000) / 1000;
    return clip;
  });

  const overlayClips = overlays.map((entry, index) => {
    const id = 'ov' + String(index + 1).padStart(2, '0');
    return {
      src: 'scenes/' + id + '.html',
      id,
      at: entry.at,
      time: [0, entry.scene.duration],
      attrs: {
        'data-shot-id': id,
        'data-framino-motion': entry.scene.id,
        'data-framino-motion-version': entry.scene.version,
        'data-framino-test': 'true',
      },
    };
  });

  // Pre-render every page before touching disk so missing private packs or schema errors fail cleanly.
  const renderedVideoPages = scenes.map((scene) => renderPage(scene));
  const renderedOverlayPages = overlays.map((entry) => renderPage(entry.scene));

  const stage = VIEWPORTS[aspectRatio] ?? VIEWPORTS['16:9'];
  // OpenFilm stacks track 0 on top. Omit overlay track when empty to keep single-track templates minimal.
  const tracks = overlayClips.length > 0
    ? [
        { attrs: { 'data-framino-track': 'overlay' }, clips: overlayClips },
        { attrs: { 'data-framino-track': 'video' }, clips: videoClips },
      ]
    : [
        { attrs: { 'data-framino-track': 'video' }, clips: videoClips },
      ];
  const value = { stage, tracks };

  // Use the existing production bridge, not a new film.html serializer.
  const film = filmHtml(value);
  assertStable(readFilmFile(film).value, film, 'Launch template');

  // Never overwrite, merge into, or delete an existing project.
  await mkdir(root);
  await mkdir(join(root, 'scenes'));
  await mkdir(join(root, 'assets'));
  await mkdir(join(root, 'production'));
  if (screenshot) await copyFile(screenshot, join(root, image));

  for (let i = 0; i < scenes.length; i++) {
    await writeFile(join(root, videoClips[i].src), renderedVideoPages[i], { flag: 'wx' });
  }
  for (let i = 0; i < overlays.length; i++) {
    await writeFile(join(root, overlayClips[i].src), renderedOverlayPages[i], { flag: 'wx' });
  }

  await writeFile(
    join(root, 'production', 'launch-plan.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        template: built.template.id,
        templateVersion: built.template.version,
        aspectRatio,
        duration: cursor,
        origin: 'agent-code',
        demo: true,
        scenes,
        overlays,
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
  await writeFile(join(root, 'film.html'), film, { flag: 'wx' });

  return {
    root,
    template: built.template.id,
    duration: cursor,
    stage,
    scenes: scenes.length,
    overlays: overlays.length,
    estimatedCents: 0,
    demo: true,
  };
}

export async function main(args) {
  const [command, ...rest] = args;
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    strict: true,
    options: {
      template: { type: 'string' },
      product: { type: 'string' },
      ratio: { type: 'string' },
      screenshot: { type: 'string' },
      accent: { type: 'string' },
      background: { type: 'string' },
      pack: { type: 'string' },
      category: { type: 'string' },
      access: { type: 'string' },
      'budget-cents': { type: 'string' },
    },
  });

  const packPath = values.pack ?? process.env.FRAMINO_LAUNCH_PACK;
  if (packPath) await loadPrivatePack(packPath);

  if (command === 'list' && !rest.length) return registry;

  if (command === 'catalog' && positionals.length === 0) {
    const components = listCatalog({ category: values.category, access: values.access }).map((item) => ({
      ...item,
      installed: hasRenderer(item.id),
    }));
    return {
      totalComponents: catalog.length,
      categoryCounts: CATEGORY_COUNTS,
      privatePack: getPrivatePackStatus(),
      components,
      templates: templateCatalog.map((tpl) => ({ ...tpl, installed: hasTemplate(tpl.id) })),
    };
  }

  if (command === 'templates' && positionals.length === 0) {
    return templateCatalog.map((tpl) => ({ ...tpl, installed: hasTemplate(tpl.id) }));
  }

  if (command === 'preview' && positionals.length === 1) {
    return renderPage(
      normalizeScene({
        id: positionals[0],
        aspectRatio: values.ratio ?? '16:9',
      }),
    );
  }

  if (command === 'plan' && positionals.length === 1) {
    const { readFile } = await import('node:fs/promises');
    const shots = JSON.parse(await readFile(positionals[0], 'utf8'));
    // A CLI dry-run never grants spending approval.
    return planRoutes(shots, {
      budgetCents: values['budget-cents'] === undefined ? 0 : Number(values['budget-cents']),
    });
  }

  if (command === 'create' && positionals.length === 1 && values['budget-cents'] === undefined) {
    return createLaunchProject(positionals[0], {
      template: values.template,
      product: values.product,
      aspectRatio: values.ratio,
      screenshot: values.screenshot,
      accentColor: values.accent,
      background: values.background,
      packPath,
    });
  }

  throw new Error(
    'Usage: launch.mjs list | catalog [--category CAT] [--access free|paid] | templates | preview <component> [--ratio 16:9|9:16] [--pack PATH] | plan <shots.json> [--budget-cents N] | create <new-folder> [--template ID] [--product NAME] [--ratio 16:9|9:16] [--screenshot FILE] [--accent HEX] [--background HEX] [--pack PATH]',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2))
    .then((result) => {
      process.stdout.write(typeof result === 'string' ? result : JSON.stringify(result, null, 2) + '\n');
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
