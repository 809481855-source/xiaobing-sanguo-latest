/** Refuse to advertise a build whose entry point refers to missing output. */
export function validateLiveSnapshot(files) {
  const html = files.get('index.html')?.toString('utf8');
  if (!html) throw new Error('Live build did not produce index.html');
  const script = /<script\s+type="module"\s+src="(game-[a-f0-9]{16}\.js)"/.exec(html)?.[1];
  const stylesheet = /href="(style\.css)(?:\?[^\"]*)?"/.exec(html)?.[1];
  const rawPacks = /<script\s+id="startup-asset-packs"\s+type="application\/json">([^<]+)<\/script>/.exec(html)?.[1];
  if (!script || !stylesheet || !rawPacks) throw new Error('Incomplete live index: missing script, stylesheet or resource manifest');
  const packs = JSON.parse(rawPacks);
  const required = new Set([script, stylesheet, ...Object.values(packs)]);
  if (!Object.keys(packs).length) throw new Error('Live resource manifest is empty');
  for (const path of required) {
    if (typeof path !== 'string' || path.includes('/') || !files.has(path) || !files.get(path).length) {
      throw new Error(`Live build references a missing resource: ${String(path)}`);
    }
  }
}
