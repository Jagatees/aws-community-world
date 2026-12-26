import { addMarkerImageFallback, getMemberImage } from './memberMarkers.js';
import { getRepresentedMemberCount } from './memberCounts.js';

const PREVIEW_COUNT = 3;
const CATEGORY_PLACEHOLDERS = {
  heroes: 'https://d1.awsstatic.com/getting-started-guides/new-heros-nov-2022/AWS-Heroes%20program-community-heroes_logo_dark.efe13e0d50fdf64d8a4524bf876d79a64dd82488.png',
  'community-builders': 'https://3sky.github.io/awscb-content-catalog/Logo.png',
  'cloud-clubs': '/student-builder-group-logo.png',
};

export const PORTRAIT_GROUP_CATEGORIES = new Set(['heroes', 'community-builders', 'cloud-clubs']);

export function getPortraitGroupCount(cluster) {
  return getRepresentedMemberCount(cluster.members);
}

export function getPortraitGroupMembers(cluster) {
  if (!cluster.members[0]?.clusterOnly) return cluster.members;
  return cluster.members.flatMap(member => {
    if (!member.ledBy?.length) return [member];
    return member.ledBy.map((leader, index) => ({
      id: `${member.id}-preview-${index}`,
      name: leader.name || member.name,
      avatarUrl: leader.imageUrl || '',
      isNew: Boolean(leader.isNew),
    }));
  });
}

export const getPortraitPlaceholder = (category) => CATEGORY_PLACEHOLDERS[category] || CATEGORY_PLACEHOLDERS.heroes;
export const getMapboxPortraitSeparation = (zoom) => Math.min(Math.max((zoom - 1.15) / 1.75, 0), 1);

const AVATAR_LAYOUTS = {
  1: [{ size: 36, x: 0, y: 0, sx: 0, sy: 0, z: 2 }],
  2: [{ size: 34, x: -10, y: 0, sx: -5, sy: 0, z: 2 }, { size: 34, x: 10, y: 0, sx: 5, sy: 0, z: 1 }],
  3: [{ size: 34, x: 0, y: 7, sx: 0, sy: 1, z: 3 }, { size: 29, x: -16, y: -7, sx: -5, sy: -2, z: 2 }, { size: 29, x: 16, y: -7, sx: 5, sy: -2, z: 1 }],
};

export function createPortraitGroupAvatar(cluster, { category, color, darkMode, separation }) {
  const preview = getPortraitGroupMembers(cluster).slice(0, PREVIEW_COUNT);
  const placeholder = getPortraitPlaceholder(category);
  const border = darkMode ? '#0B1824' : '#FFFFFF';
  const bg = category === 'heroes' ? '#232F3E' : (darkMode ? '#152534' : '#FFFFFF');
  const root = document.createElement('div');
  root.dataset.portraitClusterMarker = 'true';
  root.style.cssText = 'position:relative;width:78px;height:58px';
  if (Number.isFinite(separation)) root.style.setProperty('--portrait-separation', String(separation));

  const layouts = AVATAR_LAYOUTS[preview.length] || AVATAR_LAYOUTS[3];
  preview.forEach((member, i) => {
    const l = layouts[i];
    const avatar = document.createElement('div');
    const shadow = i === 0
      ? `0 0 0 1px ${color},0 5px 12px rgba(0,0,0,${darkMode ? '.42' : '.24'})`
      : `0 3px 9px rgba(0,0,0,${darkMode ? '.38' : '.2'})`;
    avatar.style.cssText = `position:absolute;left:50%;top:50%;width:${l.size}px;height:${l.size}px;display:grid;place-items:center;overflow:hidden;border-radius:999px;border:2px solid ${border};background:${bg};box-shadow:${shadow};transform:translate(-50%,-50%) translate(calc(${l.x}px + var(--portrait-separation,0) * ${l.sx}px),calc(${l.y}px + var(--portrait-separation,0) * ${l.sy}px));transition:transform 90ms linear;z-index:${l.z}`;
    const src = getMemberImage(member);
    const img = document.createElement('img');
    addMarkerImageFallback(img, member);
    img.src = src || placeholder;
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    img.style.cssText = `width:100%;height:100%;object-fit:${src ? 'cover' : 'contain'};padding:${src ? '0' : '5px'}`;
    avatar.appendChild(img);
    root.appendChild(avatar);
  });

  const badge = document.createElement('div');
  badge.textContent = String(getPortraitGroupCount(cluster));
  badge.style.cssText = `position:absolute;left:50%;top:50%;min-width:23px;height:23px;padding:0 5px;border-radius:999px;display:grid;place-items:center;background:${color};color:${category === 'cloud-clubs' ? '#FFFFFF' : '#0F1923'};border:2px solid ${border};font-size:9px;font-weight:900;line-height:1;box-shadow:0 3px 8px rgba(0,0,0,${darkMode ? '.38' : '.2'});transform:translate(calc(11px + var(--portrait-separation,0) * 4px),calc(8px + var(--portrait-separation,0) * 2px));transition:transform 90ms linear;z-index:4`;
  root.appendChild(badge);
  return root;
}

export function createPortraitFallback(category, darkMode, member) {
  const logo = document.createElement('img');
  addMarkerImageFallback(logo, member);
  logo.src = getPortraitPlaceholder(category);
  logo.alt = '';
  logo.draggable = false;
  logo.style.cssText = `width:34px;height:34px;padding:5px;object-fit:contain;border-radius:999px;border:2px solid ${darkMode ? '#0B1824' : '#FFFFFF'};background:${category === 'heroes' ? '#232F3E' : (darkMode ? '#152534' : '#FFFFFF')}`;
  return logo;
}
