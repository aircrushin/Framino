import { mkdir, writeFile, copyFile, stat } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { registry, normalizeScene, renderPage, launchTemplate } from './motion.mjs';
import { planRoutes } from './router.mjs';
import { filmHtml, readFilmFile, assertStable } from '../../packages/framino-production/src/film.mjs';

export async function createLaunchProject(target, { product = 'Framino', aspectRatio = '16:9', screenshot, accentColor = '#64836D' } = {}) {
  if (typeof target !== 'string' || !target.trim()) throw new Error('A new project directory is required');
  const root = resolve(target);
  const extension = screenshot ? extname(screenshot).toLowerCase() : '';
  if (screenshot && (!['.png','.jpg','.jpeg','.webp'].includes(extension) || !(await stat(screenshot)).isFile())) {
    throw new Error('Screenshot must be a local PNG, JPEG or WebP file');
  }
  const image = screenshot ? 'assets/product' + extension : '';
  const scenes = launchTemplate({ product, aspectRatio, screenshot:image, accentColor });
  let cursor = 0;
  const clips = scenes.map((scene, index) => {
    const id = 'sh' + String(index + 1).padStart(2, '0');
    const clip = {
      src:'scenes/' + id + '.html', id, at:cursor, time:[0, scene.duration],
      attrs:{ 'data-shot-id':id, 'data-framino-motion':scene.id, 'data-framino-motion-version':scene.version, 'data-framino-test':'true' },
    };
    cursor = Math.round((cursor + scene.duration) * 1000) / 1000;
    return clip;
  });
  const stage = aspectRatio === '9:16' ? { w:1080,h:1920 } : { w:1920,h:1080 };
  const value = { stage, tracks:[{ attrs:{ 'data-framino-track':'video' },clips }] };
  // Use the existing production bridge, not a new film.html serializer.
  const film = filmHtml(value);
  assertStable(readFilmFile(film).value, film, 'Launch template');
  // Never overwrite, merge into, or delete an existing project.
  await mkdir(root);
  await mkdir(join(root,'scenes'));
  await mkdir(join(root,'assets'));
  await mkdir(join(root,'production'));
  if (screenshot) await copyFile(screenshot, join(root,image));
  for (let i=0;i<scenes.length;i++) {
    await writeFile(join(root,clips[i].src), renderPage(scenes[i]), { flag:'wx' });
  }
  await writeFile(join(root,'production','launch-plan.json'), JSON.stringify({
    schemaVersion:1, aspectRatio, duration:cursor, origin:'agent-code', demo:true, scenes,
  },null,2) + '\n', { flag:'wx' });
  await writeFile(join(root,'film.html'),film,{ flag:'wx' });
  return { root, duration:cursor, stage, scenes:scenes.length, estimatedCents:0, demo:true };
}

export async function main(args) {
  const [command,...rest] = args;
  const { values, positionals } = parseArgs({
    args:rest, allowPositionals:true, strict:true, options:{
      product:{type:'string'}, ratio:{type:'string'}, screenshot:{type:'string'}, accent:{type:'string'},
      'budget-cents':{type:'string'},
    },
  });
  if (command === 'list' && !rest.length) return registry;
  if (command === 'preview' && positionals.length === 1 && rest.length === 1) {
    return renderPage(normalizeScene({ id:positionals[0] }));
  }
  if (command === 'plan' && positionals.length === 1) {
    const { readFile } = await import('node:fs/promises');
    const shots = JSON.parse(await readFile(positionals[0],'utf8'));
    // A CLI dry-run never grants spending approval.
    return planRoutes(shots,{ budgetCents:values['budget-cents'] === undefined ? 0 : Number(values['budget-cents']) });
  }
  if (command === 'create' && positionals.length === 1 && values['budget-cents'] === undefined) {
    return createLaunchProject(positionals[0],{
      product:values.product, aspectRatio:values.ratio, screenshot:values.screenshot, accentColor:values.accent,
    });
  }
  throw new Error('Usage: launch.mjs list | preview <component> | plan <shots.json> [--budget-cents N] | create <new-folder> [--product NAME] [--ratio 16:9|9:16] [--screenshot FILE] [--accent HEX]');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(result => {
    process.stdout.write(typeof result === 'string' ? result : JSON.stringify(result,null,2) + '\n');
  }).catch(error => {
    console.error(error.message);
    process.exitCode=1;
  });
}
