/**
 * Collect what Rollup actually bundles (from both included modules and emitted chunks/assets),
 * plus the `openfilm` CLI's runtime dependencies. No registry access at build time.
 * A new license, missing text, or unreviewed UI bundle change fails verification.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export const noticesFile = 'THIRD_PARTY_LICENSES.txt';
const text = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim();
const manifest = (dir) => JSON.parse(text(join(dir, 'package.json')));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const licenseFile = /^(?:licen[cs]es?|copying|copyright|notice[s]?|third[ _-]?party[ _-]?(?:notices?|licen[cs]es?)|ofl)(?:[-_.](?:MIT|MPL|APACHE|BSD|ISC|GPL))?(?:\.(?:md|txt|markdown|rst|html))?$/i;
const reviewed = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'Unlicense',
  '0BSD', 'BlueOak-1.0.0', 'Python-2.0', 'OFL-1.1']);
const options = {};

// Packages that omit a license file or carry derived upstream works needing extra notices.
function supplements(id) {
  if (id.startsWith('lucide-react@')) return ['Feather-MIT'];
  return [];
}

function licenseName(pkg, id) {
  if (options[id] && options[id][0] === pkg.license) return options[id][1];
  if (!reviewed.has(pkg.license)) throw Error('Review license for ' + id + ': ' + pkg.license);
  return pkg.license;
}

function supplemental(root, name) {
  return text(join(root, 'licenses', name + '.txt'));
}

function documents(root, dir, id) {
  const files = readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile() && licenseFile.test(f.name)).map((f) => f.name);
  if (id.startsWith('lucide-react@') && !files.includes('LICENSE')) {
    throw Error('Missing primary license for ' + id);
  }
  if (id.startsWith('playwright-core@')) {
    for (const required of ['LICENSE', 'ThirdPartyNotices.txt', 'NOTICE']) {
      if (!files.includes(required)) throw Error('Missing ' + id + ' ' + required);
    }
    for (const file of readdirSync(join(dir, 'lib'), { recursive: true })) {
      if (String(file).endsWith('.LICENSE')) files.push('lib/' + String(file).replaceAll('\\', '/'));
    }
  }
  const docs = files.sort().map((file) => [file, text(join(dir, file))]);
  for (const name of supplements(id)) docs.push([name + '.txt', supplemental(root, name)]);
  if (!docs.some(([name]) => !/notice|third.party|copyright/i.test(name))) throw Error('Missing license for ' + id);
  return docs;
}

const packageId = ({ name, version }) => name + '@' + version;
const idsOf = (dirs) => new Set([...dirs].map((dir) => packageId(manifest(dir))));
const tarball = ({ name, version }) => 'https://registry.npmjs.org/' + name + '/-/' + basename(name) + '-' + version + '.tgz';

export function packageLicenses(root, dirs, scopes) {
  const catalog = new Map();
  const index = new Map();
  for (const dir of dirs) {
    const pkg = manifest(dir);
    const id = packageId(pkg);
    const license = licenseName(pkg, id);
    const docs = documents(root, dir, id);
    const entries = docs.map(([file, body]) => {
      if (body.length < 50) throw Error('Empty license or notice in ' + id + ' ' + file);
      const hash = sha(body);
      catalog.set(hash, body);
      return '  ' + file + '  sha256:' + hash;
    });
    const owner = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
    const usage = scopes && [scopes.bundle.has(id) && 'UI bundle', scopes.runtime.has(id) && 'npm dependency'].filter(Boolean);
    const record = [
      id + ' | ' + license,
      ...(usage ? ['  Included in: ' + usage.join(', ')] : []),
      ...(owner ? ['  Author (npm metadata): ' + owner] : []),
      '  ' + tarball(pkg),
      ...entries,
    ].join('\n');
    if (index.has(id) && index.get(id) !== record) throw Error('Conflicting package notices for ' + id);
    index.set(id, record);
  }
  const list = [...index.keys()].sort().map((id) => index.get(id));
  const texts = [...catalog.keys()].sort().map((key) => '--- sha256:' + key + ' ---\n' + catalog.get(key));
  return 'Package index (' + index.size + ')\nEach digest identifies a full text below.\n\n' +
    list.join('\n\n') + '\n\n' + texts.join('\n\n') + '\n';
}

// Hash references alone cannot detect a deleted record when packages share
// license texts. Check the catalog count, the separate runtime dependency tree,
// and the reviewed UI inventory (scripts/ui-notices.tsv).
export function checkStudioIndex(index, runtime, target) {
  const header = /^Package index \((\d+)\)\nEach digest identifies a full text below\.\n\n/m;
  const match = header.exec(index);
  if (!match) throw Error('Missing package index');
  const records = index.slice(match.index + match[0].length).trim().split('\n\n');
  if (records.length !== Number(match[1])) throw Error('Wrong package index count');
  const found = new Set();
  const dependencies = new Set(runtime);
  const ui = new Map();
  for (const entry of records) {
    const [line, usage] = entry.split('\n');
    const [id, license] = line.split(' | ');
    const split = id.lastIndexOf('@');
    const pkg = { name: id.slice(0, split), version: id.slice(split + 1) };
    if (split < 1 || found.has(id) || !license || line !== id + ' | ' + license ||
        !entry.includes('\n  ' + tarball(pkg) + '\n') || !/  sha256:[a-f0-9]{64}$/m.test(entry)) {
      throw Error('Invalid package record for ' + id);
    }
    found.add(id);
    const labels = dependencies.delete(id) ? ['npm dependency', 'UI bundle, npm dependency'] : ['UI bundle'];
    if (!labels.some((label) => usage === '  Included in: ' + label)) throw Error('Incorrect distribution scope for ' + id);
    if (usage.startsWith('  Included in: UI bundle')) {
      const hashes = [...entry.matchAll(/  sha256:([a-f0-9]{64})$/gm)].map((m) => m[1]);
      ui.set(id, [id, license, hashes.join(',')].join('\t'));
    }
  }
  if (dependencies.size) throw Error('Missing runtime notice for ' + [...dependencies][0]);
  if (target) checkUiNotices(ui, target);
}

// An omission in the collector itself can produce a perfectly self-consistent
// catalog. Keep the reviewed UI inputs separate from the generated file.
function checkUiNotices(ui, target) {
  if (!['studio', 'shell'].includes(target)) throw Error('Unknown UI target ' + target);
  const inventoryPath = join(import.meta.dirname, 'ui-notices.tsv');
  if (!existsSync(inventoryPath)) throw Error('Missing reviewed UI notice inventory: scripts/ui-notices.tsv');
  const rows = text(inventoryPath).split('\n').slice(1).filter(Boolean);
  const changes = [];
  for (const row of rows) {
    const [scope, id] = row.split('\t');
    if (!['both', 'studio', 'shell'].includes(scope) || !id) throw Error('Invalid reviewed UI notice: ' + row);
    if (scope !== 'both' && scope !== target) continue;
    if (!ui.has(id)) changes.push('Missing UI notice for ' + id);
    else if (ui.get(id) !== row.slice(scope.length + 1)) changes.push('Changed: ' + ui.get(id));
    ui.delete(id);
  }
  for (const entry of ui.values()) changes.push('New: ' + entry);
  if (changes.length) throw Error('Review ' + target + ' dependencies and scripts/ui-notices.tsv:\n' + changes.join('\n'));
}

// Resolve dependencies in the installed pnpm tree, including packages that block
// require.resolve(".../package.json") through their exports map.
export function runtimePackages(root) {
  const found = new Set();
  function visit(dir) {
    for (const name of Object.keys(manifest(dir).dependencies ?? {})) {
      let at = dir;
      while (!existsSync(join(at, 'node_modules', name, 'package.json'))) {
        if (dirname(at) === at) throw Error('Missing production dependency ' + name);
        at = dirname(at);
      }
      const pkg = realpathSync(join(at, 'node_modules', name));
      if (!found.has(pkg)) { found.add(pkg); visit(pkg); }
    }
  }
  visit(root);
  return found;
}

export function bundlePackages(base, bundle, included = []) {
  const dirs = new Set();
  const modules = new Set(included);
  for (const part of Object.values(bundle)) {
    const ids = part.type === 'chunk' ? Object.keys(part.modules) : part.originalFileNames;
    for (const id of ids ?? []) modules.add(id);
  }
  for (const id of modules) {
    // Also handle CommonJS proxies, Vite URL imports and relative originalFileNames for fonts.
    const file = resolve(base, id.replace(/^\0+/, '').split('?')[0]).replaceAll('\\', '/');
    const match = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)/.exec(file);
    if (!match) continue;
    if (!existsSync(join(match[1], 'package.json'))) throw Error('Cannot identify bundled dependency ' + id);
    dirs.add(match[1]);
  }
  return dirs;
}

function supplementalCredits(root) {
  return [
    text(join(root, 'licenses/SOURCES.md')),
    ...['Simple-Icons-CC0', 'Tailwind-MIT'].map((name) => name + '\n' + supplemental(root, name)),
  ].join('\n\n');
}

export function verifyStudioNotices(contents, root = join(import.meta.dirname, '../packages/openfilm'), target = 'studio') {
  // Check that every indexed reference resolves to exactly the text hashed by the collector.
  const [index, ...sections] = contents.trimEnd().split(/^--- sha256:([a-f0-9]{64}) ---\n/m);
  const wanted = new Set([...index.matchAll(/  sha256:([a-f0-9]{64})$/gm)].map((m) => m[1]));
  if (!wanted.size) throw Error('Missing third-party license index');
  for (let i = 0; i < sections.length; i += 2) {
    if (!wanted.delete(sections[i]) || sha(sections[i + 1].trim()) !== sections[i]) throw Error('Corrupt license text ' + sections[i]);
  }
  if (wanted.size) throw Error('Missing indexed license ' + [...wanted][0]);
  if (!index.startsWith(supplementalCredits(root) + '\n\nPackage index (')) throw Error('Missing or stale source guide or supplemental notices');
  const runtime = runtimePackages(root);
  checkStudioIndex(index, idsOf(runtime), target);
  // Runtime-only packages have no UI inventory. Check the license attachments
  // against the installed dependency tree, even when multiple packages share a text.
  const records = new Set(index.trimEnd().split('\n\n').map((entry) => entry.replace(/^  Included in: .*\n/m, '')));
  const installed = packageLicenses(root, runtime).split('--- sha256:')[0].trimEnd().split('\n\n').slice(1);
  for (const record of installed) {
    if (!records.has(record)) throw Error('Changed runtime notice for ' + record.split(' | ')[0]);
  }
  for (const marker of ['Cole Bemis', 'SIL OPEN FONT LICENSE Version 1.1', 'Tailwind Labs, Inc.', 'CC0 1.0 Universal']) {
    if (!contents.includes(marker)) throw Error('Missing notice: ' + marker);
  }
}

/** A Rollup output plugin shared by Studio and the desktop shell. */
export function thirdPartyNotices(base, root, target = 'studio') {
  return {
    name: 'framino-third-party-notices',
    generateBundle(_options, bundle) {
      // Rollup's module graph is independent of chunk.modules and covers
      // included modules that a transform might remove from the output map.
      const included = [...this.getModuleIds()].filter((id) => this.getModuleInfo(id)?.isIncluded);
      const deps = bundlePackages(base, bundle, included);
      const runtime = runtimePackages(root);
      const scopes = { bundle: idsOf(deps), runtime: idsOf(runtime) };
      for (const dir of runtime) deps.add(dir);
      const source = supplementalCredits(root) + '\n\n' + packageLicenses(root, deps, scopes);
      verifyStudioNotices(source, root, target);
      this.emitFile({ type: 'asset', fileName: noticesFile, source });
    },
  };
}
