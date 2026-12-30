// node scripts/use-bundle.mjs <config> <main.js>: writes a copy of a wrangler config that deploys a finished
// bundle instead of building one, and prints its name. The pipeline deploys what it has tested that way.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function useBundle(config, bundle) {
  const mains = config.match(/^\s*"main"\s*:\s*"[^"]*"/gm) ?? [];
  if (mains.length !== 1) throw new Error(`expected one "main" in the config, found ${mains.length}`);
  return config.replace(mains[0], `\n\t"main": ${JSON.stringify(bundle)},\n\t"no_bundle": true`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [source, bundle] = process.argv.slice(2);
  // Next to the original: paths in a wrangler config are relative to it.
  const target = source.replace(/\.jsonc$/, '.bundled.jsonc');
  if (target === source) throw new Error('the config has to be a .jsonc file');
  writeFileSync(target, useBundle(readFileSync(source, 'utf8'), bundle));
  console.log(target);
}
