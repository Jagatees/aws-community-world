import { chromium } from 'playwright';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../../', import.meta.url));
const formats = {
  x: [1600, 900, 4], linkedin: [1080, 1350, 5],
  youtube: [1920, 1080, 6], shorts: [1080, 1920, 5],
};
const month = process.env.CLIP_MONTH || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date()).slice(0, 7);
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error('CLIP_MONTH must use YYYY-MM');
const title = new Date(month + '-15').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const out = resolve(process.env.CLIP_OUT || join(root, 'presentation/exports', month));
const cache = join(root, 'tmp/community-clips', month);
const fps = 30;
const proof = process.argv.includes('--proof');
const selected = process.argv.slice(2).filter(value => !value.startsWith('--'));
const targets = selected.length ? selected : Object.keys(formats);
if (targets.some(kind => !Object.hasOwn(formats, kind))) throw Error('Choose x, linkedin, youtube or shorts');
await Promise.all([mkdir(out, { recursive: true }), mkdir(cache, { recursive: true })]);

const groups = ['heroes', 'community-builders', 'user-groups', 'cloud-clubs', 'golden-jackets', 'kiro-ambassadors', 'aws-ambassadors'];
const rows = Object.fromEntries(await Promise.all(groups.map(async key => [key, JSON.parse(await readFile(join(root, 'src/data', key + '.json'), 'utf8'))])));
const arrivals = Object.fromEntries(groups.map(key => [key, rows[key].filter(row => row.isNew)]));
const added = Object.values(arrivals).flat();
if (!added.length) throw Error('No NEW entries in these datasets. Skip the welcome video.');
const country = row => (row.country || row.location?.split(',').at(-1)?.trim() || '').replace(/^Korea$/, 'South Korea');
const countryCount = list => new Set(list.map(country).filter(Boolean)).size;
const members = [];
const assets = new Map();
function person(row) {
  const photo = row.avatarUrl || row.image_url || row.imageUrl || '';
  const asset = '/img/' + members.length;
  const result = { name: row.name, place: row.location || '', tag: row.specialization || row.hero_type || '', asset };
  members.push({ photo, result });
  return result;
}
const subjects = [];
function chapter(key, label, color, samples = 15) {
  const list = arrivals[key];
  if (!list.length) return;
  const display = list.slice(0, samples).map(person);
  const allCountries = new Set(list.map(country));
  const region = allCountries.size === 1 ? country(list[0]) : '';
  if (list.length === 1) {
    subjects.push({ type:'single', label, color, key, face:display[0], target:list[0] });
  } else {
    const pages = Math.ceil(display.length / 5);
    for (let page = 0; page < pages; page++) {
      const faces = display.slice(Math.floor(page * display.length / pages), Math.floor((page + 1) * display.length / pages));
      subjects.push({ type:'gallery', key, label, color, faces, count:list.length, region, page, pages, sample:list.length > samples });
    }
  }
}
const orange = '#ffac38', mint = '#72f4d0', violet = '#c6a2ff';
chapter('heroes', 'AWS Heroes', orange);
chapter('community-builders', 'Community Builders', mint);
for (const [key, label] of [['user-groups','User Groups'], ['cloud-clubs','Student Builder Groups']]) {
  const list = arrivals[key];
  if (!list.length) continue;
  const regions = Object.entries(Object.groupBy(list.filter(row => country(row)), country)).map(([name, values]) => ({ name, n: values.length })).sort((a,b) => b.n - a.n);
  const example = list.find(g => g.ledBy?.[0]?.imageUrl?.startsWith('https:') && g.name.length < 50 && g.ledBy[0].name.includes(' ')) || list[0];
  const leader = example.ledBy?.[0];
  subjects.push({ type:'groups', key, label, color: '#65d4ff', count:list.length, regions:regions.slice(0,3), countries:countryCount(list) });
  subjects.push({ type:'campus', key, label, color: '#65d4ff', place:example.location,
    name:example.name.replace(/^AWS (?:Student Builder Group at |Cloud Club at |User Group )/i,''),
    face:leader ? person(leader) : null, target:example });
}
chapter('golden-jackets', 'Golden Jackets', '#ffd071');
chapter('kiro-ambassadors', 'Kiro Ambassadors', violet);
chapter('aws-ambassadors', 'AWS Ambassadors', orange);
const total = Object.values(rows).flat().length;
const chapters = [{ type:'intro', color:orange }, ...subjects, { type:'demo', color:orange }, { type:'outro', color:orange }];
const data = { chapters, title, count:added.length, total,
  pins:added.filter(row => row.lat || row.lng).map(row => [row.lat, row.lng]) };

async function imageAsset({ photo, result }) {
  if (!photo || photo.includes('default-avatar')) {result.asset = '';return;}
  const position = /adriano-paulo-martins-torres|alex-baptista/.test(photo) ? 'north' : 'centre';
  const disk = join(cache, createHash('sha256').update(photo + (position === 'north' ? '-north' : '')).digest('hex') + '.jpg');
  try {
    let bytes;
    try { bytes = await readFile(disk); }
    catch {
      let src;
      if (/^\/ambassadors\/[\w.-]+$/.test(photo)) src = await readFile(join(root, 'public', photo));
      else {
        const url = new URL(photo);
        if (url.protocol !== 'https:' || !['avatars.builderprofile.aws.dev','goldenjacketsbrazil.com','d1.awsstatic.com','a0.awsstatic.com','images.ctfassets.net','media2.dev.to','res.cloudinary.com'].includes(url.hostname)) throw Error('unapproved portrait host');
        const response = await fetch(url, { signal:AbortSignal.timeout(15000), redirect:'error' });
        if (!response.ok) throw Error('portrait HTTP ' + response.status);
        src = Buffer.from(await response.arrayBuffer());
      }
      bytes = await sharp(src).rotate().resize(660,660,{fit:'cover',position}).jpeg({quality:96}).toBuffer();
      await writeFile(disk, bytes);
    }
    assets.set(result.asset, ['image/jpeg', bytes]);
  } catch (err) { console.warn('Using initials for', result.name, err.message); result.asset = ''; }
}
for (let i=0; i<members.length; i+=5) await Promise.all(members.slice(i,i+5).map(imageAsset));
if (process.env.CLIP_CAPTURE) {
  assets.set('/demo.png',['image/png',await readFile(process.env.CLIP_CAPTURE)]);
}
for (const name of ['earth-blue-marble.jpg', 'earth-night.jpg']) assets.set('/'+name, ['image/jpeg', await readFile(join(root,'public/textures',name))]);
for (const name of ['three.module.min.js','three.core.min.js']) assets.set('/'+name,['text/javascript',await readFile(join(root,'node_modules/three/build',name))]);
assets.set('/scene.mjs',['text/javascript', await readFile(join(root, 'presentation/community-clips/scene.mjs'))]);
assets.set('/', ['text/html', '<!doctype html><meta charset=utf-8><canvas></canvas><script type=module src=/scene.mjs></script>']);
let encoder;
const server = createServer(async (req,res) => {
  if (req.method === 'POST' && req.url === '/frame' && encoder) {
    for await (const part of req) if (!encoder.stdin.write(part)) await once(encoder.stdin, 'drain');
    res.writeHead(204).end(); return;
  }
  const asset = assets.get(req.url);
  if (!asset) {res.writeHead(404).end();return;}
  res.writeHead(200, {'Content-Type':asset[0]}); res.end(asset[1]);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const browser = await chromium.launch({ args:['--enable-gpu','--ignore-gpu-blocklist'] });
try {
  if (!assets.has('/demo.png')) {
    const { preview } = await import('vite');
    const site = await preview({root, preview:{host:'127.0.0.1',port:43973,open:false}});
    const demo = await browser.newPage({viewport:{width:1600,height:1000}, reducedMotion:'reduce'});
    try {
      const key = ['golden-jackets', 'community-builders', 'heroes', 'kiro-ambassadors', 'aws-ambassadors', 'user-groups', 'cloud-clubs']
        .find(k => arrivals[k].some(p => p.lat || p.lng)) || groups.find(k => arrivals[k].length);
      await demo.goto(site.resolvedUrls.local[0] + '?tab=' + key + '&view=orbit&new=1', {waitUntil:'domcontentloaded'});
      await demo.getByText('New this month', {exact:true}).first().waitFor({timeout:20000});
      await demo.waitForTimeout(4200);
      assets.set('/demo.png', ['image/png', await demo.screenshot({path:join(cache,'directory.png')})]);
    } finally {await demo.close();await site.close();}
  }
  const page = await browser.newPage();
  page.on('pageerror', err=>console.error(err));
  page.on('console',msg=>{ if(msg.type()!=='warning') console.log(msg.text()); });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(()=>typeof window.startFilm === 'function',null,{timeout:10000});
  await page.evaluate(data=>window.startFilm(data), data);
  for (const format of targets) {
    const [width,height,beats]=formats[format];
    const sceneFrames = beats*20; // Project soundtrack, 90 BPM at 30 fps.
    const frames = chapters.length*sceneFrames;
    const duration = frames/fps;
    console.log(format,width,height,duration.toFixed(1)+'s',data.count+' arrivals',data.total+' entries');
    await page.evaluate(config=>window.setLayout(config), {width,height,sceneFrames,format});
    if (proof) {
      for(let i=0;i<chapters.length;i++){
        const jpg=await page.evaluate(frame=>window.proofFrame(frame), Math.round((i+.53)*sceneFrames));
        await writeFile(join(cache, format+'-'+i+'.jpg'), Buffer.from(jpg,'base64'));
      }
      continue;
    }
    const path = join(out,'aws-globe-'+month+'-'+format+'.mp4');
    const temp = path.replace('.mp4','.rendering.mp4');
    encoder = spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0',
      '-stream_loop','-1','-i',join(root,'presentation/update-video/public/soundtrack.wav'),
      '-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-preset','veryfast','-crf','16',
      '-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-g','60',
      '-af','volume=7dB,afade=t=out:st='+(duration-1.45)+':d=1.4','-c:a','aac','-b:a','192k','-ar','48000',
      '-t',String(duration),'-movflags','+faststart','-metadata','title=AWS Globe | ' + title,
      '-metadata','comment=Earth night lights adapted from Solar System Scope, https://www.solarsystemscope.com/textures/ (CC BY 4.0). Original AWS Globe project music.',temp],
    { windowsHide:true,stdio:['pipe','ignore','inherit'] });
    const done = once(encoder,'close');
    try { await page.evaluate(frames=>window.renderFilm(frames), frames); }
    finally { encoder.stdin.end(); }
    const [code] = await done;
    if(code) throw Error('FFmpeg exited with '+code);
    encoder=null;
    await rename(temp,path);
    console.log('Saved',path);
  }
} finally {
  if(encoder)encoder.kill();
  await browser.close();
  server.close();
}
