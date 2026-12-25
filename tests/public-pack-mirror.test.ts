import assert from 'node:assert/strict';
import test from 'node:test';
import { publicPackMirror } from '../src/platform/web-packs.ts';

test('public H5 uses a CDN only for fingerprinted packs on the authorized site', () => {
  const location = { hostname: '809481855-source.github.io', pathname: '/xiaobing-sanguo-latest/' };
  assert.match(publicPackMirror(location, { image: 'battle-assets-031dbf1dc00ca2af.bin' })!, /xiaobing-sanguo-latest@gh-pages/);
  assert.equal(publicPackMirror(location, { image: 'assets/old.png' }), undefined);
  assert.equal(publicPackMirror({ ...location, hostname: 'example.com' }, { image: 'battle-assets-031dbf1dc00ca2af.bin' }), undefined);
  assert.equal(publicPackMirror({ ...location, pathname: '/another-game/' }, { image: 'battle-assets-031dbf1dc00ca2af.bin' }), undefined);
});
