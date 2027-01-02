# Cloud City

A new 3D game mode in the Workshop tab (`?view=workshops&mode=city`). It sits beside Cloud Carnival (`mode=world`) and the card view; neither changes.

A floating theme-park island has three districts. In each, the player builds a small AWS system as a living city: put service buildings on pads, join them with roads, then send visitor traffic through. Jams explain what is wrong. A mid-level incident forces one design change. Kiro narrates each mission. Winning links to real workshops.

Fixed angled camera (no walking). Touch, mouse and keyboard. Must work at 320px wide.

## Ownership

| Part | Files |
|---|---|
| Models | `tools/blender/build_city.py`, `public/models/city/*.glb`, `public/models/city/manifest.json` |
| Rules | `src/city/levels.js`, `src/city/sim.js`, `scripts/test-city-sim.mjs` |
| Scene and UI | `src/city/scene.js`, `src/components/CloudCity.jsx`, `src/components/CloudCity.css` |
| Integration | `src/utils/workshops.js`, `src/components/WorkshopsPage.jsx` (lead only) |

Do not edit files outside your row. The working tree holds uncommitted user work: never run `git checkout`, `restore`, `stash`, `reset` or `clean`.

## Ids

Service ids are catalog ids from `src/data/workshops.json`:
`amazon-s3`, `aws-lambda`, `amazon-dynamodb`, `amazon-api-gateway`, `amazon-cloudfront`, `amazon-simple-queue-service-sqs`, `amazon-rekognition`, `aws-glue`, `amazon-athena`, `amazon-cloudwatch`, `amazon-ec2`.

Level ids: `photo`, `tickets`, `crowd`. The visitor entry node id is `users`.

## Models contract

- One GLB per file: `<service id>.glb` for each of the 11 services, plus `island.glb`, `district-photo.glb`, `district-tickets.glb`, `district-crowd.glb`, `kiro.glb`, `visitor.glb`, `pad.glb`.
- 1 unit = 1 m, +Y up in glTF, origin at the bottom centre. Fronts face +Z.
- Service buildings fit a 2.6 x 2.6 footprint, height 1.5 to 4. Each has a silhouette that says what the service does (S3 bucket storehouse, Lambda workshop, queue depot, CDN towers, and so on), recognisable from a 45 degree view.
- `pad.glb` fits 3 x 3, height under 0.3. `visitor.glb` is under 0.8 tall. `kiro.glb` is the ghost from `public/kiro/` (about 1.5 tall).
- `island.glb` is a floating island with top surface at y=0, playable area x and z in [-11, 11] kept flat and clear. The district files are decoration placed at the same origin, only outside that flat area (radius 12 to 17), themed per level.
- Colours through materials only, no image textures. Emissive materials allowed. Each service at most 6k triangles, island at most 20k, all files together under 2.5 MB, no Draco.
- `manifest.json`: `{ "<file stem>": { "file": "<name>.glb", "triangles": n, "bytes": n } }`.
- Reproducible: `D:\Blender\blender.exe -b -P tools/blender/build_city.py`.

## Rules contract

`src/city/levels.js` and `src/city/sim.js` are plain ES modules with no DOM or three imports. All state functions are pure and return a new state (or the same one if the action is invalid).

```js
export const SERVICES;   // { [id]: { name, short, does } }  does = one plain sentence
export const LEVELS;     // [{ id, title, district, goal, intro, palette:[serviceId], topics:RegExp,
                         //    pads:[{ id, x, z, label, stage:'build'|'incident' }],  x,z in [-9,9], >=4.5 apart
                         //    users:{ x, z }, source:url }]
export function createGame(levelId);
export function place(state, padId, serviceId);   // replaces what is there
export function remove(state, padId);             // also drops its links
export function toggleLink(state, fromId, toId);  // directed, direction = request flow
export function run(state);                       // start or retry traffic
export function tick(state, seconds);
export function hint(state);                      // string, never changes state
export const CITY_KEY = 'aws-community-world.city.v1';
export function readProgress(raw);                // { stars: { photo: 0..3, ... } }
export function recordWin(progress, levelId, stars);
export function isUnlocked(progress, levelId);
```

State shape the UI reads:

```js
{ levelId, phase: 'build'|'running'|'incident'|'won',
  placed: { [padId]: serviceId }, links: [[fromId, toId]],
  message: { speaker: 'Kiro', text, tone: 'info'|'good'|'bad' },
  health: 0..100, served, target, dropped,
  jam: null | { at: nodeId, reason },
  requests: [{ key, from, to, t /*0..1*/, status: 'moving'|'jammed' }],
  stars: 0..3, failedRuns }
```

`visiblePads(state)` returns the pads to show (incident pads appear only once the incident starts).

`phase` is `incident` while the player is fixing the surge; pressing `run` again tests the fix. Nothing is timed while building. There is no dead end: every failure can be fixed and retried.

AWS behaviour stated to the player must be accurate. Cite the AWS documentation URL per level in `source`, and in a comment beside each incident.

## Scene and UI contract

`export default function CloudCity({ darkMode, onExit })` fills the same area the carnival does. Lazy loaded; it owns its three renderer and disposes everything on unmount.

- Screens: island map (pick a district, shows stars and locks) and the level.
- Level: palette of services with their `does` line, click pad then service (or service then pad), link mode by clicking two nodes, Run, Hint, undo/remove, back to map.
- Every action also works from HTML controls (keyboard and screen reader), not only by clicking the canvas. Kiro's messages use `aria-live`.
- Loads GLBs from `/models/city/<id>.glb` with `GLTFLoader`; if one fails, use a coloured box with a label. If WebGL is unavailable, the HTML controls still play the whole game.
- Respect `prefers-reduced-motion`.
- After a win: stars, what you built and why, and up to 3 real workshops from the catalog that use the level's services, preferring titles matching `topics`, linking to `url` (new tab, `rel="noopener noreferrer"`).
- Progress in `localStorage` under `CITY_KEY`, tolerant of blocked storage.
