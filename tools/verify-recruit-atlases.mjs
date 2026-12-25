import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import specs from '../assets/battle/recruit-atlases.json' with { type: 'json' };
import { NEW_RECRUIT_SOURCES, NEW_RECRUIT_WALK_SOURCES } from '../src/battle/new-recruits.ts';

/** Do not silently ship outdated sprites after an artist replaces an authored PNG. */
export async function verifyRecruitAtlasSources(root, read = readFile, catalog = specs) {
  const paths = [...NEW_RECRUIT_SOURCES, ...NEW_RECRUIT_WALK_SOURCES].map(([, path]) => path);
  const expected = paths.map(path => path.slice('assets/battle/'.length)).sort();
  if (JSON.stringify(expected) !== JSON.stringify(Object.keys(catalog).sort())) {
    throw new Error('Recruit atlas sources changed. Run py -3.12 tools/pack-recruit-atlases.py before building.');
  }
  const pages = new Map();
  for (const spec of Object.values(catalog)) {
    const page = 'assets/battle/' + spec.file;
    if (!spec.pageHash || (pages.has(page) && pages.get(page) !== spec.pageHash)) throw new Error(`Recruit atlas page metadata is invalid: ${page}`);
    pages.set(page, spec.pageHash);
  }
  await Promise.all([...pages].map(async ([path, hash]) => {
    const actual = createHash('sha256').update(await read(root + path)).digest('hex');
    if (actual !== hash) throw new Error(`Recruit atlas page stale: ${path}. Run py -3.12 tools/pack-recruit-atlases.py before building.`);
  }));
  await Promise.all(paths.map(async path => {
    const key = path.slice('assets/battle/'.length);
    const bytes = await read(root + path);
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== catalog[key].sourceHash) throw new Error(`Recruit atlas stale: ${path}. Run py -3.12 tools/pack-recruit-atlases.py before building.`);
  }));
}
