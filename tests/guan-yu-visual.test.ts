import test from 'node:test';
import assert from 'node:assert/strict';
import { GUAN_BODY_CELL, GUAN_SPIN_CELL, GUAN_OUTER_ANGLES, guanUltimatePoseRect, guanUltimateSpinRect, drawGuanUltimateBody, drawGuanUltimateSpin } from '../src/battle/guan-yu-ultimate-fx.ts';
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


test('outer blade follows the approved frame phases behind the unchanged body and inner blade', () => {
  const body={} as CanvasImageSource, outer={} as CanvasImageSource;
  const events: any[]=[];
  const ctx={globalAlpha:1, save(){}, restore(){}, translate(...v:number[]){events.push(['translate',...v])},
    scale(...v:number[]){events.push(['scale',...v])}, rotate(v:number){events.push(['rotate',v])},
    drawImage(image:CanvasImageSource,...v:number[]){events.push(['draw',image,...v])}} as unknown as CanvasRenderingContext2D;
  const rect=guanUltimateSpinRect(360,900);
  assert.equal(GUAN_OUTER_ANGLES.length, GUAN_SPIN_CELL.frames);
  for(let i=0;i<=GUAN_SPIN_CELL.frames;i++) {
    events.length=0;
    drawGuanUltimateSpin(ctx,body,360,900,(i+.01)*GUAN_SPIN_CELL.frameMs/1000,.7,outer);
    assert.deepEqual(events[0],['translate',rect.x+160*rect.scale,rect.y+160*rect.scale]);
    assert.deepEqual(events[1],['scale',520*rect.scale/256,380*rect.scale/256]);
    assert.deepEqual(events[2],['rotate',GUAN_OUTER_ANGLES[i%GUAN_SPIN_CELL.frames]]);
    assert.equal(events[3][1],outer); assert.equal(events[4][1],body);
    assert.deepEqual(events[4].slice(-4),[rect.x,rect.y,rect.width,rect.height]);
  }
  events.length=0;
  drawGuanUltimateSpin(ctx,body,360,900,0,1);
  assert.equal(events.length,1); assert.equal(events[0][1],body);
});
