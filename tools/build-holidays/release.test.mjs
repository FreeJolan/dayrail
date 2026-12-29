import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { bump, files, verify } from './release.mjs';

test('bump only a published stable version and validate all files before writing', t => {
  const root = mkdtempSync(join(tmpdir(), 'dayrail-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const paths = files.slice(1).map(file => join(root, file));
  const before = [
    '{\n  "version": "1.2.9"\n}', '{\n  "version": "1.2.9"\n}',
    '[package]\nname = "dayrail-desktop"\nversion = "1.2.9"',
    '[[package]]\nname = "another"\nversion = "1.2.9"\n[[package]]\nname = "dayrail-desktop"\nversion = "1.2.9"',
  ];
  paths.forEach((path, i) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, before[i]);
  });
  assert.throws(() => bump(root, 'v1.2.8'), /latest/);
  writeFileSync(paths[3], before[3].replaceAll('1.2.9', '1.2.8'));
  assert.throws(() => bump(root, 'v1.2.9'), /Cargo.lock/);
  writeFileSync(paths[3], before[3]);
  assert.deepEqual(paths.map(path => readFileSync(path, 'utf8')), before);
  assert.equal(bump(root, 'v1.2.9'), 'v1.2.10');
  for (const path of paths) assert.match(readFileSync(path, 'utf8'), /1\.2\.10/);
  assert.match(readFileSync(paths[3], 'utf8'), /"another"\nversion = "1.2.9"/);
});

function fixture() {
  const platforms = {};
  const assets = new Set(['latest.json', 'DayRail_1.2.3_aarch64.dmg', 'DayRail_1.2.3_x64.dmg',
    'dayrail.mjs', 'dayrail-skill.tar.gz']);
  for (const [name, keys] of [
    ['DayRail_aarch64.app.tar.gz', ['darwin-aarch64', 'darwin-aarch64-app']],
    ['DayRail_x64.app.tar.gz', ['darwin-x86_64', 'darwin-x86_64-app']],
    ['DayRail_1.2.3_x64_en-US.msi', ['windows-x86_64', 'windows-x86_64-msi']],
    ['DayRail_1.2.3_x64-setup.exe', ['windows-x86_64-nsis']],
    ['DayRail_1.2.3_amd64.AppImage', ['linux-x86_64', 'linux-x86_64-appimage']],
    ['DayRail_1.2.3_amd64.deb', ['linux-x86_64-deb']],
    ['DayRail-1.2.3-1.x86_64.rpm', ['linux-x86_64-rpm']],
  ]) {
    assets.add(name);
    assets.add(name + '.sig');
    for (const key of keys) platforms[key] = {
      url: 'https://github.com/a/b/releases/download/v1.2.3/' + name, signature: name + '.sig',
    };
  }
  const release = {
    tag_name: 'v1.2.3', draft: true, prerelease: false,
    assets: [...assets].map(name => ({ name, id: name, state: 'uploaded', size: 100 })),
  };
  const manifest = { version: '1.2.3', platforms };
  return { release, manifest, check: () => verify('v1.2.3', 'a/b', release,
    id => id === 'latest.json' ? JSON.stringify(manifest) : id) };
}

test('only a complete draft for this version can be published', () => {
  const { release, manifest, check } = fixture();
  check();
  release.draft = false;
  assert.throws(check, /Unexpected release/);
  release.draft = true;
  manifest.version = '1.2.4';
  assert.throws(check, /version mismatch/);
  manifest.version = '1.2.3';
  release.assets.pop();
  assert.throws(check, /Missing asset/);
});

test('reject missing platforms, swapped defaults and mismatched signatures', () => {
  const { manifest: { platforms }, check } = fixture();
  const linux = platforms['linux-x86_64'];
  platforms['linux-x86_64'] = platforms['windows-x86_64'];
  assert.throws(check, /Invalid platform/);
  platforms['linux-x86_64'] = linux;
  linux.signature = 'other';
  assert.throws(check, /signature mismatch/);
  delete platforms['darwin-aarch64'];
  assert.throws(check, /Missing updater target/);
});
