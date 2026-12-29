// Executed only from the trusted repository checkout, never from PR text.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = 'apps/desktop';
const tauri = desktop + '/src-tauri';
export const files = [
  'apps/web/src/data/holidays/zh-CN.json',
  desktop + '/package.json', tauri + '/tauri.conf.json',
  tauri + '/Cargo.toml', tauri + '/Cargo.lock',
];

export function bump(root, latest) {
  const current = JSON.parse(readFileSync(resolve(root, files[1]), 'utf8')).version;
  if (!/^\d+\.\d+\.\d+$/.test(current) || latest !== 'v' + current) {
    throw new Error('Desktop version does not match the latest public release');
  }
  const [major, minor, patch] = current.split('.');
  const next = [major, minor, Number(patch) + 1].join('.');
  const replacements = files.slice(1).map(file => {
    const path = resolve(root, file);
    const text = readFileSync(path, 'utf8');
    const prefix = file.endsWith('.json') ? '  "version": "' :
      file.endsWith('.lock') ? 'name = "dayrail-desktop"\nversion = "' : '[package]\nname = "dayrail-desktop"\nversion = "';
    const before = prefix + current + '"';
    if (text.split(before).length !== 2) throw new Error('Unexpected version in ' + file);
    return [path, text.replace(before, prefix + next + '"')];
  });
  for (const [path, text] of replacements) writeFileSync(path, text);
  return 'v' + next;
}

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', timeout: 60000 }).trim();
}

// The updater manifest is shared by four concurrent builds. A successful
// build matrix alone does not guarantee that all entries survived.
export function verify(tag, repo, release, download) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag) || release.tag_name !== tag ||
      !release.draft || release.prerelease) throw new Error('Unexpected release');
  const version = tag.slice(1);
  const assets = new Map(release.assets.filter(a => a.state === 'uploaded' && a.size > 0)
    .map(a => [a.name, a.id]));
  function requireAsset(name) {
    if (!assets.has(name)) throw new Error('Missing asset: ' + name);
    return assets.get(name);
  }
  for (const name of ['dayrail.mjs', 'dayrail-skill.tar.gz',
    'DayRail_' + version + '_x64.dmg', 'DayRail_' + version + '_aarch64.dmg']) requireAsset(name);
  const manifest = JSON.parse(download(requireAsset('latest.json')));
  if (manifest.version !== version) throw new Error('Updater version mismatch');
  const targets = {
    'darwin-aarch64': 'DayRail_aarch64.app.tar.gz',
    'darwin-x86_64': 'DayRail_x64.app.tar.gz',
    'linux-x86_64-appimage': 'DayRail_' + version + '_amd64.AppImage',
    'linux-x86_64-deb': 'DayRail_' + version + '_amd64.deb',
    'linux-x86_64-rpm': 'DayRail-' + version + '-1.x86_64.rpm',
    'windows-x86_64-msi': 'DayRail_' + version + '_x64_en-US.msi',
    'windows-x86_64-nsis': 'DayRail_' + version + '_x64-setup.exe',
  };
  const prefix = 'https://github.com/' + repo + '/releases/download/' + tag + '/';
  const signatures = new Map();
  for (const [key, name] of Object.entries(targets)) {
    requireAsset(name);
    const signature = download(requireAsset(name + '.sig')).trim();
    if (!signature || manifest.platforms[key]?.url !== prefix + name) {
      throw new Error('Missing updater target: ' + key);
    }
    signatures.set(prefix + name, signature);
  }
  const aliases = {
    'linux-x86_64': 'linux-x86_64-appimage',
    'windows-x86_64': 'windows-x86_64-msi',
    'darwin-x86_64-app': 'darwin-x86_64',
    'darwin-aarch64-app': 'darwin-aarch64',
  };
  for (const [key, target] of Object.entries(aliases)) {
    if (manifest.platforms[key]?.url !== prefix + targets[target]) throw new Error('Invalid platform: ' + key);
  }
  for (const [key, entry] of Object.entries(manifest.platforms)) {
    if (!entry.signature || signatures.get(entry.url) !== entry.signature.trim()) {
      throw new Error('Updater signature mismatch: ' + key);
    }
  }
}

function publish(tag, sha) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag) || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('Invalid release ref');
  const repo = process.env.GITHUB_REPOSITORY;
  const api = 'repos/' + repo;
  const ref = gh('api', api + '/git/ref/tags/' + tag, '--jq', '.object.sha');
  if (ref !== sha || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== sha) throw new Error('Tag or checkout moved');
  const release = JSON.parse(gh('api', api + '/releases?per_page=100',
    '--jq', '.[] | select(.tag_name == "' + tag + '")'));
  if (!release) throw new Error('No matching draft release');
  verify(tag, repo, release, id => gh('api', api + '/releases/assets/' + id, '-H', 'Accept: application/octet-stream'));
  const latest = gh('api', api + '/releases/latest', '--jq', '.tag_name');
  const previous = tag.replace(/\d+$/, n => String(Number(n) - 1));
  if (latest !== previous) throw new Error('A different version has shipped');
  gh('release', 'edit', tag, '--draft=false', '--latest', '--notes',
    '更新中国大陆节假日和调休安排。\n\nUpdated mainland China holidays and makeup workdays.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , command, tag, sha] = process.argv;
  if (command === 'bump') console.log(bump(process.cwd(), tag));
  else if (command === 'publish') publish(tag, sha);
  else if (command === 'files') console.log([...files].sort().join('\n'));
  else throw new Error('Unknown command');
}
