import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { motionAdapter, registry, normalizeScene, renderPage, launchTemplate } from '../../../skills/framino-launch/motion.mjs';
import { COMPONENT_PROTOCOL_VERSION, validateComponentDefinition } from '../../../skills/framino-launch/protocol.mjs';
import { planRoutes } from '../../../skills/framino-launch/router.mjs';
import { createLaunchProject } from '../../../skills/framino-launch/launch.mjs';
import { readFilmFile, filmHtml } from '../src/film.mjs';

test('free registry contains five unique versioned, editable components', () => {
  assert.equal(registry.length,5);
  assert.equal(new Set(registry.map(item=>item.id)).size,5);
  for (const item of registry) {
    assert.equal(item.access,'free');
    assert.equal(item.editable,true);
    for (const aspectRatio of item.aspectRatios) {
      const scene=normalizeScene({id:item.id,aspectRatio});
      assert.equal(scene.version,item.version);
      assert.match(renderPage(scene),/window\.film/);
    }
  }
});
test('component protocol and native adapter are frozen before consumers integrate', () => {
  assert.equal(motionAdapter.protocolVersion, COMPONENT_PROTOCOL_VERSION);
  assert.equal(motionAdapter.engine, 'motion');
  assert.equal(motionAdapter.resolve('title-reveal').id, 'title-reveal');
  assert.equal(Object.isFrozen(motionAdapter), true);
  assert.equal(Object.isFrozen(motionAdapter.registry), true);
  for (const definition of registry) {
    assert.equal(validateComponentDefinition(definition), definition);
    assert.equal(Object.isFrozen(definition), true);
    assert.equal(Object.isFrozen(definition.props), true);
  }
  assert.throws(() => normalizeScene({ id: 'title-reveal', version: '0.0.1' }), /requires version/);
});
test('schema rejects unsafe or invalid props, duration and ratios', () => {
  for(const input of [
    {id:'missing'},
    {id:'title-reveal',duration:0},
    {id:'title-reveal',duration:Infinity},
    {id:'title-reveal',aspectRatio:'1:1'},
    {id:'title-reveal',props:{script:'alert(1)'}},
    {id:'title-reveal',props:{background:'url(evil)'}},
    {id:'product-browser-reveal',props:{screenshot:'assets/../private.png'}},
    {id:'product-browser-reveal',props:{screenshot:'https://example.com/a.png'}},
    {id:'metric-count',props:{value:NaN}},
  ]) assert.throws(()=>normalizeScene(input));
});
test('scene text is escaped and the serialized page is reproducible', () => {
  const malicious='</script><script>alert(1)</script>';
  const scene={id:'title-reveal',props:{title:malicious}};
  const html=renderPage(scene);
  assert.equal(html,renderPage(scene));
  assert.ok(!html.includes(malicious));
  assert.match(html,/\\u003c\/script/);
  assert.match(html,/connect-src 'none'/);
});
test('router prefers valid media, then motion; paid generation fails closed', () => {
  const shots=[
    {shot_id:'sh01',asset:{asset_id:'image-1',status:'valid',kind:'image'},componentId:'title-reveal',requiresGenerative:true,estimatedCents:100},
    {shot_id:'sh02',componentId:'title-reveal',requiresGenerative:true,estimatedCents:100},
    {shot_id:'sh03',requiresGenerative:true,estimatedCents:40},
    {shot_id:'sh04',requiresGenerative:true,estimatedCents:70},
    {shot_id:'sh05',requiresGenerative:true},
    {shot_id:'sh06'},
  ];
  const dry=planRoutes(shots,{budgetCents:100});
  assert.deepEqual(dry.routes.map(r=>r.route),['reuse','motion','blocked','blocked','blocked','blocked']);
  assert.deepEqual(dry.routes.slice(2).map(r=>r.reason),['approval-required','budget-exceeded','estimate-required','select-existing-asset-or-motion']);
  assert.equal(dry.reservedCents,40);
  const approved=planRoutes(shots,{budgetCents:100,approved:true});
  assert.equal(approved.routes[2].route,'ai-video');
  assert.equal(approved.routes[3].route,'blocked');
  assert.throws(()=>planRoutes([shots[0],shots[0]]));
  assert.throws(()=>planRoutes(shots,{budgetCents:-1}));
});
test('template has six scenes totaling 30 seconds in both formats', () => {
  for (const aspectRatio of ['16:9','9:16']) {
    const scenes=launchTemplate({aspectRatio});
    assert.equal(scenes.length,6);
    assert.equal(scenes.reduce((n,s)=>n+s.duration,0),30);
    assert.ok(scenes.every(s=>s.aspectRatio===aspectRatio));
  }
});
test('new project uses native film serialization and refuses overwrites', async () => {
  const temp=await mkdtemp(join(tmpdir(),'framino-launch-'));
  try {
    for(const aspectRatio of ['16:9','9:16']) {
      const root=join(temp,aspectRatio.replace(':','-'));
      const result=await createLaunchProject(root,{aspectRatio});
      assert.equal(result.duration,30);
      assert.equal(result.estimatedCents,0);
      const text=await readFile(join(root,'film.html'),'utf8');
      const {value}=readFilmFile(text);
      assert.equal(filmHtml(value,text),text);
      assert.deepEqual(value.stage,aspectRatio==='16:9'?{w:1920,h:1080}:{w:1080,h:1920});
      assert.equal(value.tracks[0].clips.length,6);
      for(const clip of value.tracks[0].clips) {
        assert.equal(clip.attrs['data-framino-test'],'true');
        assert.match(await readFile(join(root,clip.src),'utf8'),/window\.film/);
      }
      await assert.rejects(()=>createLaunchProject(root,{aspectRatio}),{code:'EEXIST'});
      assert.equal(await readFile(join(root,'film.html'),'utf8'),text);
    }
  } finally {
    await rm(temp,{recursive:true,force:true});
  }
});
