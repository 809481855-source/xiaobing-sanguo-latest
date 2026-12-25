import test from 'node:test';
import assert from 'node:assert/strict';
import { GUAN_BODY_CELL, GUAN_SPIN_CELL, guanUltimatePoseRect, guanUltimateSpinRect, drawGuanUltimateBody, drawGuanUltimateSpin } from '../src/battle/guan-yu-ultimate-fx.ts';
import { GENERAL_SCALE, heroSourceEyeHeight } from '../src/battle/hero-attack-atlas.ts';

test('Guan Yu spin and held pose use the original body scale and identical foot anchor in every cel', () => {
  const rect=guanUltimatePoseRect(360,900);
  assert.ok(Math.abs(rect.scale*GUAN_BODY_CELL.eyeToFoot - heroSourceEyeHeight('hero-guan-yu')!*GENERAL_SCALE)<1e-9);
  assert.ok(Math.abs(rect.x+GUAN_BODY_CELL.footX*rect.scale-360)<1e-9);
  assert.ok(Math.abs(rect.y+GUAN_BODY_CELL.footY*rect.scale-900)<1e-9);
  const calls:number[][]=[];
  const ctx={globalAlpha:1,save(){},restore(){},drawImage(_img:CanvasImageSource,...args:number[]){calls.push(args)}} as unknown as CanvasRenderingContext2D;
  for(let i=0;i<5;i++) drawGuanUltimateBody(ctx,{} as CanvasImageSource,360,900,i,1);
  for(const c of calls) assert.deepEqual(c.slice(4),calls[0].slice(4));
  assert.deepEqual(calls.map(c=>c[0]),[0,384,768,1152,1536]);
});

test('approved combined Guan spin stays anchored and follows all 27 frames at 21ms, then loops', () => {
  const rect=guanUltimateSpinRect(360,900), cell=GUAN_SPIN_CELL;
  assert.ok(Math.abs(rect.scale*cell.eyeToFoot-heroSourceEyeHeight('hero-guan-yu')!*GENERAL_SCALE)<1e-9);
  assert.ok(Math.abs(rect.x+cell.footX*rect.scale-360)<1e-9);
  assert.ok(Math.abs(rect.y+cell.footY*rect.scale-900)<1e-9);
  assert.equal(rect.width,rect.height,'no nonuniform distortion');
  const calls:number[][]=[];
  const ctx={globalAlpha:1,save(){},restore(){},drawImage(_img:CanvasImageSource,...args:number[]){calls.push(args)}} as unknown as CanvasRenderingContext2D;
  for(let i=0;i<=cell.frames;i++) drawGuanUltimateSpin(ctx,{} as CanvasImageSource,360,900,(i+.01)*cell.frameMs/1000,1);
  for(const c of calls) assert.deepEqual(c.slice(4),calls[0].slice(4));
  for(let i=0;i<cell.frames;i++) assert.deepEqual(calls[i].slice(0,4),[(i%6)*320,Math.floor(i/6)*320,320,320]);
  assert.deepEqual(calls[cell.frames].slice(0,4),calls[0].slice(0,4));
});
