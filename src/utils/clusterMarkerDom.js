import { addMarkerImageFallback, createNewMemberBadgeElement, getCountryFlagUrl, getMemberBadgeLabel, getMemberCountry, getMemberCountryFlagUrl, getMemberImage, hasNewMember } from './memberMarkers';
import { createPortraitFallback, createPortraitGroupAvatar, getPortraitGroupCount, PORTRAIT_GROUP_CATEGORIES } from './portraitGroupMarker';
import { createAreaClusterElement } from './mapClusters';
import { registerLocation } from './markerSelection';

const MAX_CLUSTER_AVATARS = 4;

export function getHeatColor(size) {
  if (size >= 12) return '#BF0816';
  if (size >= 7) return '#FF9900';
  if (size >= 4) return '#F2CC0C';
  return '#2D72D2';
}

export function formatLiveCountdown(targetValue, prefix = '', compact = true) {
  const difference = new Date(targetValue).getTime() - Date.now();
  if (!Number.isFinite(difference)) return '';
  if (difference <= 0) return `${prefix}Happening today`;
  const totalSeconds = Math.floor(difference / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = String(Math.floor((totalSeconds % 86_400) / 3_600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3_600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return compact
    ? `${prefix}${days}d ${hours}h ${minutes}m ${seconds}s to go`
    : `${prefix}${days} days ${hours} hours ${minutes} minutes ${seconds} seconds`;
}

function makeCountBadge(text, bg, textColor, borderColor, offset = '-4px') {
  const badge = document.createElement('div');
  badge.textContent = text;
  badge.style.cssText = `position:absolute;right:${offset};bottom:${offset};min-width:20px;height:20px;padding:0 5px;border-radius:999px;display:flex;align-items:center;justify-content:center;background:${bg};color:${textColor};border:2px solid ${borderColor};font-size:10px;font-weight:800;line-height:1`;
  return badge;
}

function getPortraitCategoryLabel(category) {
  if (category === 'community-builders') return 'Community Builders';
  if (category === 'cloud-clubs') return 'Student Builder Groups';
  return 'Heroes';
}

/**
 * Unified DOM cluster marker factory shared by Mapbox/MapLibre (globe & flat) and ClassicGlobeScene.
 */
export function createClusterMarkerElement(cluster, {
  category,
  color,
  darkMode,
  mode = 'map',
  portraitCluster = PORTRAIT_GROUP_CATEGORIES.has(category),
  compactOverview = false,
  separation,
  onClick,
  onWheel,
}) {
  if (mode === 'map' && cluster.isApproximate) {
    return createAreaClusterElement(cluster, { color, darkMode, onClick });
  }

  const communityDay = cluster.members.find((m) => m.category === 'community-days');
  const userGroup = cluster.members.find((m) => m.category === 'user-groups');
  const singleMember = cluster.members.length === 1 ? cluster.members[0] : null;
  const userGroupFlagUrl = userGroup ? getMemberCountryFlagUrl(userGroup) : '';
  const flagUrl = communityDay ? getCountryFlagUrl(communityDay.country) : userGroupFlagUrl;
  const isPastCommunityDay = Boolean(communityDay) && cluster.members.every((m) => m.eventStatus === 'past');
  const markerColor = isPastCommunityDay ? '#D22C2C' : color;
  const borderColor = darkMode ? '#0B1824' : '#FFFFFF';
  const count = getPortraitGroupCount(cluster);
  const numericMarker = mode === 'globe'
    ? cluster.isApproximate || (compactOverview && count > 1)
    : !portraitCluster && cluster.members.some(member => member.clusterOnly);

  const button = document.createElement('button');
  registerLocation(button, cluster);
  button.type = 'button';
  button.dataset.memberCount = String(count);
  if (mode === 'globe') button.dataset.globeMarker = cluster.isApproximate ? 'area' : 'location';

  const subject = category === 'builder-events' ? 'Builder Center events'
    : communityDay ? 'Community Days'
    : category === 'user-groups' || category === 'cloud-clubs' ? 'groups' : 'members';
  let ariaLabel = `${count} ${subject} at this location`;
  if (cluster.isApproximate) {
    ariaLabel = `${count} ${subject} in this area. Zoom in to see source locations.`;
  } else if (category === 'builder-lofts' && singleMember) {
    ariaLabel = `${singleMember.city} Builder Loft · ${singleMember.status === 'open' ? 'Open' : 'Announced'} · approximate city location`;
  } else if (singleMember && count === 1) {
    ariaLabel = [singleMember.name, singleMember.location].filter(Boolean).join(' — ') || 'View details';
  }
  button.setAttribute('aria-label', ariaLabel);

  const shadow = numericMarker
    ? 'none'
    : communityDay
      ? (isPastCommunityDay ? 'drop-shadow(0 0 22px rgba(210,44,44,0.9))' : 'drop-shadow(0 0 18px rgba(255,153,0,0.72))')
      : mode === 'globe'
        ? (darkMode ? 'drop-shadow(0 8px 16px rgba(0,0,0,0.45))' : 'drop-shadow(0 8px 16px rgba(23,50,75,0.22))')
        : 'drop-shadow(0 10px 22px rgba(0,0,0,0.42))';

  button.style.cssText = `display:flex;align-items:center;justify-content:center;position:${mode === 'globe' ? 'relative' : 'absolute;left:0;top:0'};padding:0;border:0;background:transparent;cursor:pointer;pointer-events:auto;transform:translate(-50%,-50%);filter:${shadow}`;

  const frame = document.createElement('div');
  const minW = cluster.members.length > 1 ? '52px' : '34px';
  const minH = cluster.members.length > 1 ? '40px' : '34px';
  frame.style.cssText = `display:flex;align-items:center;justify-content:center;position:relative;min-width:${minW};min-height:${minH}${communityDay ? `;border-radius:999px;box-shadow:${isPastCommunityDay ? '0 0 0 10px rgba(210,44,44,0.16)' : '0 0 0 8px rgba(255,153,0,0.12)'}` : ''}`;

  const images = [];
  if (!numericMarker) {
    const limit = portraitCluster ? 3 : MAX_CLUSTER_AVATARS;
    for (const member of cluster.members) {
      const src = getMemberImage(member);
      if (src) images.push({ src, name: member.name });
      if (images.length === limit) break;
    }
  }

  if (numericMarker) {
    frame.textContent = count.toLocaleString();
    frame.style.cssText = `display:flex;align-items:center;justify-content:center;position:relative;min-width:34px;min-height:34px;padding:0 7px;border-radius:50%;border:2px solid ${darkMode ? '#132535' : '#FFFFFF'};background:${color};color:${category === 'cloud-clubs' ? '#FFFFFF' : '#0F1923'};font-size:12px;font-weight:800;font-variant-numeric:tabular-nums`;
    button.title = ariaLabel;
  } else if (portraitCluster && count > 1) {
    frame.style.width = '78px';
    frame.style.height = '58px';
    frame.appendChild(createPortraitGroupAvatar(cluster, { category, color, darkMode, separation }));
    if (mode === 'globe') button.title = `${count} ${getPortraitCategoryLabel(category)}. Click to zoom in.`;
  } else if (flagUrl) {
    const isCd = Boolean(communityDay);
    const flag = document.createElement('img');
    addMarkerImageFallback(flag, communityDay || userGroup, true);
    flag.src = flagUrl;
    flag.alt = `${isCd ? communityDay.country : getMemberCountry(userGroup)} flag`;
    flag.width = 30;
    flag.height = 30;
    flag.draggable = false;
    flag.decoding = 'async';
    if (mode === 'globe') flag.loading = 'lazy';
    flag.style.cssText = `width:30px;height:30px;object-fit:cover;border-radius:999px;border:3px solid ${markerColor};background:${markerColor}${isCd ? '' : `;box-shadow:0 0 0 2px ${borderColor}`}`;
    frame.appendChild(flag);
    if (cluster.members.length > 1) {
      frame.appendChild(makeCountBadge(`+${cluster.members.length - 1}`, markerColor, isCd ? '#FFFFFF' : '#0F1923', borderColor, '-6px'));
    }
  } else if (portraitCluster && images.length === 0) {
    frame.appendChild(createPortraitFallback(category, darkMode, cluster.members[0]));
  } else if (images.length > 0) {
    const imgSize = images.length > 1 ? 24 : 30;
    images.forEach((member, index) => {
      const img = document.createElement('img');
      addMarkerImageFallback(img, member);
      img.src = member.src;
      img.alt = member.name;
      img.width = imgSize;
      img.height = imgSize;
      img.draggable = false;
      img.decoding = 'async';
      if (mode === 'globe') img.loading = 'lazy';
      img.style.cssText = `width:${imgSize}px;height:${imgSize}px;object-fit:cover;border-radius:999px;border:2px solid ${borderColor};background:${darkMode ? '#152534' : '#F0F7FF'};margin-left:${index === 0 ? '0' : '-10px'};transform:translateY(${index % 2 === 0 ? '-2px' : '2px'});z-index:${images.length - index}`;
      frame.appendChild(img);
    });
  } else {
    const badge = document.createElement('div');
    badge.textContent = getMemberBadgeLabel(cluster.members[0]);
    badge.style.cssText = `width:34px;height:34px;border-radius:999px;background:${color};border:2px solid ${borderColor};display:flex;align-items:center;justify-content:center;color:#0F1923;font-size:10px;font-weight:800;line-height:1;letter-spacing:0.04em`;
    frame.appendChild(badge);
    if (cluster.members.length > 1) {
      frame.appendChild(makeCountBadge(`+${cluster.members.length - 1}`, color, '#0F1923', borderColor));
    }
  }

  if (!numericMarker && !portraitCluster && !communityDay && !userGroupFlagUrl && images.length > 0 && cluster.members.length > MAX_CLUSTER_AVATARS) {
    frame.appendChild(makeCountBadge(`+${cluster.members.length - MAX_CLUSTER_AVATARS}`, color, '#0F1923', borderColor));
  }

  if (hasNewMember(cluster.members)) {
    frame.appendChild(createNewMemberBadgeElement(darkMode));
  }

  button.appendChild(frame);

  if (communityDay) {
    const tooltip = document.createElement('div');
    tooltip.style.cssText = `position:absolute;left:50%;bottom:calc(100% + 18px);width:min(280px,72vw);padding:12px 14px;border-radius:12px;background:${darkMode ? 'rgba(8,16,24,0.96)' : 'rgba(255,255,255,0.97)'};border:1px solid ${isPastCommunityDay ? 'rgba(225,74,74,0.7)' : 'rgba(255,153,0,0.72)'};color:${darkMode ? '#FFFFFF' : '#0F1923'};text-align:left;opacity:0;visibility:hidden;transform:translate(-50%,6px) scale(0.96);transform-origin:bottom center;transition:opacity 170ms cubic-bezier(0.22,1,0.36,1),transform 170ms cubic-bezier(0.22,1,0.36,1),visibility 170ms;pointer-events:none;box-shadow:0 18px 44px rgba(0,0,0,0.34);z-index:30`;
    const title = document.createElement('strong');
    title.style.cssText = 'display:block;font-size:13px;line-height:1.3';
    title.textContent = singleMember ? communityDay.name : ariaLabel;
    const details = document.createElement('span');
    details.style.cssText = `display:block;margin-top:4px;font-size:11px;color:${darkMode ? '#A7BDCF' : '#537190'}`;
    details.textContent = singleMember
      ? [communityDay.eventDateLabel, communityDay.location].filter(Boolean).join(' · ')
      : 'Select to explore these events';
    tooltip.append(title, details);
    if (singleMember) {
      const countdown = document.createElement('span');
      countdown.className = 'community-day-countdown';
      countdown.style.cssText = `display:block;margin-top:8px;font-size:11px;font-weight:800;color:${isPastCommunityDay ? '#FF7B7B' : markerColor}`;
      countdown.textContent = communityDay.countdownLabel || '';
      if (communityDay.countdownAt && Number.isFinite(Date.parse(communityDay.countdownAt))) {
        countdown.dataset.countdownAt = communityDay.countdownAt;
        countdown.dataset.countdownPrefix = communityDay.countdownPrefix || '';
        countdown.textContent = formatLiveCountdown(communityDay.countdownAt, communityDay.countdownPrefix, mode === 'globe');
      }
      tooltip.appendChild(countdown);
      if (communityDay.profileUrl) {
        const hint = document.createElement('span');
        hint.style.cssText = `display:block;margin-top:6px;font-size:10px;color:${darkMode ? '#8B9BAA' : '#6B8196'}`;
        hint.textContent = 'Open the official event site ↗';
        tooltip.appendChild(hint);
      }
    }
    button.appendChild(tooltip);
    const show = () => {
      tooltip.style.opacity = '1';
      tooltip.style.visibility = 'visible';
      tooltip.style.transform = 'translate(-50%,0) scale(1)';
    };
    const hide = () => {
      tooltip.style.opacity = '0';
      tooltip.style.visibility = 'hidden';
      tooltip.style.transform = 'translate(-50%,6px) scale(0.96)';
    };
    button.onmouseenter = show;
    button.onmouseleave = hide;
    button.onfocus = show;
    button.onblur = hide;
  }

  button.onpointerdown = (e) => e.stopPropagation();
  button.onpointerup = (e) => e.stopPropagation();
  if (onWheel) {
    button.onwheel = (e) => { e.preventDefault(); e.stopPropagation(); onWheel(e); };
  }
  button.onclick = (e) => { e.stopPropagation(); onClick(e); };

  if (mode === 'globe') {
    button.querySelectorAll('img').forEach((img) => { img.loading = 'lazy'; img.decoding = 'async'; });
  }
  return button;
}

export function createCountrySpotlightElement(member, index, darkMode) {
  const wrapper = document.createElement('button');
  registerLocation(wrapper, { members: [member] });
  wrapper.type = 'button';
  wrapper.setAttribute('aria-label', member.name);
  wrapper.style.cssText = 'position:absolute;left:0;top:0;padding:0;border:0;background:transparent;cursor:pointer;pointer-events:auto;transform:translate(-50%,-100%);filter:drop-shadow(0 16px 28px rgba(0,0,0,0.42));will-change:transform,opacity';

  const line = document.createElement('div');
  line.style.cssText = `position:absolute;left:50%;top:38px;width:2px;height:${96 + (index % 3) * 24}px;transform:translateX(-50%);background:linear-gradient(180deg,rgba(255,255,255,0.9),rgba(191,8,22,0.9),rgba(255,153,0,0.4));border-radius:999px;box-shadow:0 0 18px rgba(255,153,0,0.45)`;

  const avatar = document.createElement('div');
  avatar.style.cssText = `position:relative;width:42px;height:42px;border-radius:999px;border:2px solid ${darkMode ? '#FFFFFF' : '#0F1923'};background:#BF0816;display:flex;align-items:center;justify-content:center;overflow:hidden;box-shadow:0 0 0 4px rgba(191,8,22,0.28),0 0 24px rgba(255,153,0,0.45)`;

  const imageUrl = getMemberImage(member);
  if (imageUrl) {
    const img = document.createElement('img');
    addMarkerImageFallback(img, member);
    img.src = imageUrl;
    img.alt = member.ledBy?.find((l) => l?.name)?.name || member.name;
    img.draggable = false;
    img.decoding = 'async';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover';
    avatar.appendChild(img);
  } else {
    const initials = document.createElement('span');
    initials.textContent = getMemberBadgeLabel(member);
    initials.style.cssText = 'color:#FFFFFF;font-size:11px;font-weight:900';
    avatar.appendChild(initials);
  }

  const label = document.createElement('div');
  label.textContent = member.name.replace('AWS Student Builder Group at ', '');
  label.style.cssText = `position:absolute;left:50%;top:-28px;transform:translateX(-50%);max-width:180px;padding:4px 8px;border-radius:999px;background:${darkMode ? 'rgba(8,16,24,0.86)' : 'rgba(255,255,255,0.9)'};border:1px solid ${darkMode ? 'rgba(255,255,255,0.22)' : 'rgba(15,25,35,0.14)'};color:${darkMode ? '#FFFFFF' : '#0F1923'};font-size:10px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`;

  wrapper.append(label, line, avatar);
  wrapper.onpointerdown = (e) => e.stopPropagation();
  wrapper.onpointerup = (e) => e.stopPropagation();
  return wrapper;
}
