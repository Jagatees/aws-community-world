import * as THREE from 'three';

// The fascia and roof belong to a district, even if the service appears in several filters.
const districts = {
  'AI & Machine Learning': ['#187f91', '#5bf4e2', 'observatory'],
  Compute: ['#d86137', '#ffd46e', 'rocket'],
  Serverless: ['#d67624', '#ffd782', 'rocket'],
  Containers: ['#3274bb', '#81ddff', 'stack'],
  Storage: ['#318066', '#abef7e', 'tank'],
  Databases: ['#7947bb', '#dfb0ff', 'tank'],
  Analytics: ['#6055c9', '#a7bbff', 'stack'],
  'Application Integration': ['#b13f73', '#ffb6bc', 'observatory'],
  'Developer Tools': ['#3e64ac', '#8fcbff', 'stack'],
  'Security, Identity & Compliance': ['#af3c54', '#ff9983', 'tower'],
  'Networking & Content Delivery': ['#6551ab', '#b99bfe', 'tower'],
};
const roofs = ['observatory', 'tower', 'tank', 'rocket', 'stack'];
export function districtStyle(shop) {
  if (shop.id === 'aws-kiro') return ['#7948c2', '#d1aaff', 'tower'];
  return districts[shop.streetId] || [shop.streetColor, '#ffe1aa', roofs[(shop.avenue + shop.block) % roofs.length]];
}

const navy = '#20334e', chalk = '#fff0d2', gold = '#fbb953', glass = '#3f6680';
export function createDistrictArt({ group, box, roundBox, sphere, drum, icon, sign, textTexture, halo }) {
  function planter(parent, x, z, hue) {
    const pot = group(parent, [x, 0, z]);
    roundBox(pot, [0, .28, 0], [1.92, .56, .78], chalk, .14);
    roundBox(pot, [0, .55, 0], [1.77, .12, .67], '#264555', .055);
    for (let i = 0; i < 7; i++) {
      const px = -.69 + .23 * i, h = [.53, .28, .57, .42, .66, .3, .5][i];
      sphere(pot, [px, .6 + h * .55, i % 2 ? .11 : -.07], [.245, h, .24], ['#368973', '#acd95e', '#50b484', '#77ce88'][i % 4]).rotation.z = -px * .66;
      if (i % 2) sphere(pot, [px, .8 + h, .24], [.12, .12, .12], i === 3 ? hue : gold);
    }
  }

  function rooftop(root, roof, base, trim) {
    const top = group(root, [0, 5.55, -.55]);
    if (roof === 'observatory') {
      drum(top, [0, .42, 0], [3.52, .84, 3.52], navy);
      drum(top, [0, .75, 0], [3.6, .11, 3.6], trim, true);
      sphere(top, [0, .83, 0], [3.4, 2.54, 3.4], base);
      const telescope = group(top, [0, 1.95, 1.2]); telescope.rotation.set(1.15, -.38, 0, 'YXZ');
      for (const [y, r, h, c] of [[1.2, .83, 3.1, chalk], [2.25, .9, .23, base], [2.8, .95, .54, navy], [3.1, .76, .08, trim]]) {
        drum(telescope, [0, y, 0], [r, h, r], c, c === trim);
      }
    } else if (roof === 'rocket') {
      const rocket = group(top, [0, 2.25, 0]); rocket.rotation.z = -.26;
      sphere(rocket, [0, 0, 0], [1.38, 2.85, 1.38], chalk);
      sphere(rocket, [0, 1.85, 0], [1.02, 1.2, 1.02], base);
      for (const s of [-1, 1]) sphere(rocket, [s * 1.16, -1.55, 0], [.45, 1.24, .65], base).rotation.z = s * .4;
      for (const [r, z, c] of [[.66, 1.22, navy], [.51, 1.32, trim]]) drum(rocket, [0, .22, z], [r, .25, r], c, c === trim).rotation.x = Math.PI / 2;
    } else if (roof === 'tank') {
      for (let i = 0; i < 3; i++) {
        drum(top, [0, .56 + i * 1.2, 0], [2.65, 1.1, 2.65], i % 2 ? navy : base);
        drum(top, [0, 1.08 + i * 1.2, 0], [2.68, .12, 2.68], trim, true);
      }
      sphere(top, [0, 3.55, 0], [2.4, .48, 2.4], chalk);
    } else if (roof === 'tower') {
      for (const s of [-1, 1]) box(top, [s * .68, 1.86, 0], [.28, 4.15, .28], navy).rotation.z = s * .33;
      for (let i = 0; i < 4; i++) drum(top, [0, .18 + i * 1.08, 0], [1.8 - i * .38, .16, 1.8 - i * .38], i === 3 ? trim : base, i === 3);
      sphere(top, [0, 4.2, 0], [.54, .54, .54], trim);
    } else {
      for (let i = 0; i < 3; i++) {
        roundBox(top, [0, .7 + i * 1.17, 0], [5.5 - i * 1.05, 1.14, 4.5 - i * .68], i === 1 ? chalk : base, .24);
        for (let j = -2; j <= 2; j++) box(top, [j * .58, .67 + i * 1.17, 2.25 - i * .34], [.32, .49, .08], i === 1 ? navy : trim, i !== 1);
      }
    }
  }

  function pavilion(root, shop) {
    const open = Boolean(shop.count);
    const [district, light, roof] = districtStyle(shop);
    const base = open ? district : '#576b86', trim = open ? light : '#a0b8ca';
    for (const s of [-1, 1]) {
      roundBox(root, [s * 3.14, 2.05, -.39], [3.69, 4.1, 8.42], open ? chalk : '#a6afbd', .44);
      roundBox(root, [s * 3.19, 1.8, 3.77], [3.24, 3.4, .48], navy, .22);
      // Recessed display windows, instrument racks, lamps and a planted sill.
      roundBox(root, [s * 2.85, 1.98, 4.04], [2.25, 2.64, .2], open ? '#ed9858' : glass, .095);
      if (open) {
        box(root, [s * 2.86, 2.45, 4.145], [2.21, .06, .04], '#ffdfa1', true);
        for (const n of [-1, 0, 1]) {
          const rack = group(root, [s * (3.15 + n * .4), 1.65, 4.16]);
          box(rack, [0, 0, 0], [.35, .97, .09], '#344361');
          for (let j = 0; j < 4; j++) box(rack, [0, .35 - j * .23, .05], [.21, .055, .025], j % 2 ? trim : gold, true);
        }
      }
      box(root, [s * 2.85, 2.58, 4.155], [2.29, .09, .09], navy);
      box(root, [s * 2.45, 1.98, 4.16], [.08, 2.8, .09], navy);
      for (let i = 0; i < 4; i++) {
        box(root, [s * 3.24, 2.7 + i * .14, 4.17], [1.48, .045, .1], '#9c573c');
        roundBox(root, [s * 4.31, .76 + i * .66, 4], [.66, .57, .24], '#314764', .08);
        box(root, [s * 4.31, .81 + i * .66, 4.13], [.35, .06, .04], i % 2 ? trim : gold, open);
      }
      planter(root, s * 2.94, 4.44, trim);
      roundBox(root, [s * 4.82, 1.68, 3.43], [.27, 3.22, 1], base, .11);
      box(root, [s * 1.54, 1.67, 4.35], [.07, 3.24, .1], trim, open);
      box(root, [s * 3.12, .1, 4.07], [3.55, .15, 1.22], base);
      if (open) halo(root, [s * 2.79, 1.9, 4.22], 3.5, '#ffbb63', .26);
    }
    roundBox(root, [0, 4.34, -.31], [10.06, 2, 8.72], base, .4);
    roundBox(root, [0, 5.44, -.31], [10.28, .43, 8.85], chalk, .2);
    roundBox(root, [0, 3.6, 4.42], [9.83, .35, 1.53], navy, .15);
    roundBox(root, [0, 3.48, 4.64], [9.5, .14, .95], '#ffe19b', .065, open);
    roundBox(root, [0, 4.6, 4.26], [9.25, 2.14, .96], base, .36);
    roundBox(root, [0, 4.61, 4.71], [8.96, 1.88, .21], navy, .1);
    roundBox(root, [0, 3.69, 4.9], [8.58, .1, .12], trim, .05, open);
    icon(root, root, [-3.48, 4.64, 4.84], 1.4, shop);
    const name = shop.name.replace(/^(Amazon|AWS)\s+/, '');
    sign(root, root, [.84, 4.6, 4.85], [6.52, 1.62], textTexture(root, name,
      open ? shop.count + (shop.count === 1 ? ' WORKSHOP' : ' WORKSHOPS') : 'SERVICE INFO', null, true));
    if (open) rooftop(root, roof, base, trim);
    else roundBox(root, [0, 5.92, -.6], [7.5, .85, 6.5], base, .4);
  }

  function bunting(root, shop) {
    const strand = group(root, [0, 0, 9.5]);
    const accent = districtStyle(shop)[1];
    for (let i = -7; i <= 7; i++) {
      const y = 9.35 + .025 * i * i;
      box(strand, [0, y, i * .72], [.04, .044, .73], '#34415b').rotation.x = -i * .069;
      drum(strand, [0, y - .1, i * .72], [.054, .24, .054], navy);
      const hue = i % 2 ? '#ffe5a2' : i % 4 ? accent : '#ff997b';
      sphere(strand, [0, y - .31, i * .72], [.12, .16, .12], hue, true);
      if (i % 2) halo(strand, [0, y - .31, i * .72], 1.06, hue, .55);
    }
  }
  return { pavilion, bunting, planter };
}

// A camera-centred sky keeps the horizon stable while walking. The planet and
// its shadowed rings are evaluated in direction space, so they have no seams.
export function addWorkshopSky(owner, resource) {
  const material = resource(owner, new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { night: { value: 1 } },
    vertexShader: `varying vec3 ray;
      void main(){ ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 ray;
      uniform float night;
      float hash(vec2 v){return fract(sin(dot(v,vec2(57.17,111.9)))*43758.54);}
      void main(){
        vec3 d=normalize(ray);
        float alt=max(d.y,0.);
        vec3 sky=mix(vec3(1.,.78,.56),vec3(.205,.56,1.),smoothstep(.01,.42,alt));
        sky=mix(sky,vec3(.075,.26,.73),smoothstep(.24,.94,alt));
        vec3 dusk=mix(vec3(1.,.38,.26),vec3(.365,.175,.55),smoothstep(.0,.29,alt));
        dusk=mix(dusk,vec3(.048,.065,.271),smoothstep(.19,.6,alt));
        dusk=mix(dusk,vec3(.012,.019,.093),smoothstep(.5,.95,alt));
        vec2 stars=vec2(atan(d.z,d.x),asin(d.y))*55.;
        float seed=hash(floor(stars));
        vec2 star=fract(stars)-vec2(.2+.6*seed,.2+.6*hash(floor(stars)+1.));
        float glow=1.-smoothstep(.01,.105,length(star));
        dusk+=glow*step(.85,seed)*smoothstep(.12,.49,alt)*.96;
        sky=mix(sky,dusk,night);
        vec3 aim=normalize(vec3(.375,.503,1.));
        vec3 right=normalize(cross(aim,vec3(0.,1.,0.)));
        vec2 p=vec2(dot(d,right),dot(d,cross(right,aim)))/.128;
        p=mat2(.948,-.318,.318,.948)*p;
        float r=length(p), ring=length(vec2(p.x,p.y*4.6));
        if(dot(d,aim)>.92){
          sky+=vec3(.095,.034,.061)*max(0.,2.-r);
          float shade=clamp(dot(vec3(p,sqrt(max(0.,1.-r*r))),normalize(vec3(.72,.72,.22))),0.,1.);
          float cloud=.07*sin(p.y*22.+1.9*p.x*p.x)+.052*sin(12.*p.y+p.x*p.x);
          vec3 planet=mix(vec3(.31,.19,.55),vec3(1.,.68,.55),shade+cloud);
          planet+=vec3(.35,.21,.19)*pow(min(1.,r),9.);
          sky=mix(sky,planet,(1.-smoothstep(.992,1.003,r))*(.66+.32*night));
          if(p.y<0.||r>1.){
            float band=smoothstep(1.2,1.22,ring)*(1.-smoothstep(1.52,1.54,ring));
            band*=1.-.72*smoothstep(1.36,1.37,ring)*(1.-smoothstep(1.408,1.42,ring));
            band+=smoothstep(1.6,1.61,ring)*(1.-smoothstep(1.63,1.64,ring));
            sky=mix(sky,vec3(1.,.78,.6),band*.83);
          }
        }
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
  }));
  const dome = new THREE.Mesh(resource(owner, new THREE.SphereGeometry(150, 48, 32)), material);
  // Draw after opaque scenery so depth testing skips the sky shader behind
  // buildings and paving. Transparent signs and glows still render above it.
  dome.renderOrder = 2;
  owner.add(dome);
  return dome;
}

// Collect the little pools of light in a single point draw per streamed group.
// They share depth testing with the architecture, including behind the visitor.
export function createLampGlows(owner, resource) {
  const lamp = resource(owner, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { pixels: { value: 1 }, brightness: { value: 1 } },
    vertexShader: `attribute vec4 tint;
      attribute float size;
      uniform float pixels;
      varying vec4 vTint;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        vTint=tint;
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(size*pixels*projectionMatrix[1][1]/max(.1,-mv.z),1.,400.);
      }`,
    fragmentShader: `varying vec4 vTint;
      uniform float brightness;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float falloff=max(0.,1.-length(p));
        gl_FragColor=vec4(vTint.rgb,vTint.a*falloff*falloff*brightness);
        #include <colorspace_fragment>
      }`,
  }));
  function halo(parent, pos, size, color, intensity) {
    const pin = new THREE.Object3D();
    pin.position.set(...pos);
    pin.userData.lamp = [...new THREE.Color(color).toArray(), intensity, size];
    parent.add(pin);
  }
  function collect(root, inverse) {
    const positions = [], tints = [], sizes = [], pins = [];
    const point = new THREE.Vector3();
    root.traverse(node => {
      if (!node.userData.lamp) return;
      const [r, g, b, a, size] = node.userData.lamp;
      point.setFromMatrixPosition(node.matrixWorld).applyMatrix4(inverse);
      positions.push(point.x, point.y, point.z);
      tints.push(r, g, b, a); sizes.push(size); pins.push(node);
    });
    if (!pins.length) return;
    pins.forEach(pin => pin.removeFromParent());
    const shape = resource(root, new THREE.BufferGeometry());
    shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    shape.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 4));
    shape.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));
    root.add(new THREE.Points(shape, lamp));
  }
  return { halo, collect, uniforms: lamp.uniforms };
}
