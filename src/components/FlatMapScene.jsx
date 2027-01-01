import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { geoGraticule10, geoPath } from 'd3-geo';
import { countries as COUNTRY_FEATURES, MapLayerCanvas, MapLayerControls } from './MapLayers';
import { getMemberBadgeLabel, getMemberCountryFlagUrl, getMemberImage, hasNewMember } from '../utils/memberMarkers';
import { clusterMembersByCoordinates } from '../utils/mapCoordinates';
import { clusterScreenLocations, markerInViewport } from '../utils/screenMapClusters';
import { markerClickSelection, registerLocation } from '../utils/markerSelection';
import { getRepresentedMemberCount } from '../utils/memberCounts';
import { globeKeyboardControls, handleGlobeKey, useGlobeWheel, useGlobeZoom } from '../hooks/useGlobeControls';
import { buildProjection, changeView, focusMarker, initialView, MAP_HEIGHT, MAP_WIDTH, MAX_ZOOM } from '../utils/flatMapCamera';
import { useSvgClusterAnimation } from '../hooks/useSvgClusterAnimation';
import './FlatMapScene.css';

const CATEGORY_COLORS = {
  'heroes': '#FF9900',
  'community-builders': '#1A9C3E',
  'user-groups': '#00A1C9',
  'cloud-clubs': '#BF0816',
  'kiro-events': '#7B61FF',
  'builder-events': '#32C9D3',
  'community-days': '#FF9900',
  'builder-lofts': '#FFB454',
  'aws-ambassadors': '#2D72D2',
  'golden-jackets': '#D4AF37',
  'news': '#FF9900',
};

const MAX_CLUSTER_AVATARS = 3;
const ZOOM_STEP = 1.35;
const WHEEL_ZOOM_SENSITIVITY = 0.0015;
const GRATICULE = geoGraticule10();

export default function FlatMapScene(props) {
  const { category, flyToTarget } = props;
  const [layer, setLayer] = useState(null);
  const key = [category, flyToTarget?.lat, flyToTarget?.lng, flyToTarget?.nonce].join(':');
  return <FlatMap key={key} {...props} layer={layer} setLayer={setLayer} />;
}

function FlatMap({ layer, setLayer, category, members, onMarkerClick, darkMode, flyToTarget, zoomCommand, hideControls = false, lightweight = false }) {
  const [pan, setView] = useState(() => initialView(flyToTarget));
  const manualZoom = pan.zoom;
  const [isDragging, setIsDragging] = useState(false);
  const [svgScale, setSvgScale] = useState(1);
  const surfaceRef = useRef(null);
  const svgRef = useRef(null);
  const cameraRef = useRef(null);
  const previousView = useRef(flyToTarget ? initialView() : null);
  // Project the destination once, then animate from the inverse camera transform.
  useLayoutEffect(() => {
    const from = previousView.current;
    previousView.current = null;
    if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const scale = from.zoom / pan.zoom;
    const x = from.x - scale * pan.x + (1 - scale) * MAP_WIDTH / 2;
    const y = from.y - scale * pan.y + (1 - scale) * MAP_HEIGHT / 2;
    const flight = cameraRef.current.animate([
      { transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' },
      { transform: 'none' },
    ], { duration: 850, easing: 'cubic-bezier(.22,.72,.18,1)' });
    return () => flight.cancel();
  }, [pan]);
  const pointers = useRef(new Map());
  const suppressClickRef = useRef(false);
  const sourceLocations = useMemo(() => clusterMembersByCoordinates(members), [members]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      const scale = Math.min(rect.width / MAP_WIDTH, rect.height / MAP_HEIGHT);
      if (scale > 0) setSvgScale(scale);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const { countries, graticulePath, markers } = useMemo(() => {
    const projection = buildProjection(manualZoom);

    const path = geoPath(projection);
    const radius = manualZoom >= MAX_ZOOM ? 0 : 48 / svgScale;
    const clusteredMarkers = clusterScreenLocations(sourceLocations, projection, radius)
      .filter(cluster => Number.isFinite(cluster.x) && Number.isFinite(cluster.y)).map((cluster) => {
      const visibleImages = [];
      // Phones use initials; decoding hundreds of full-size portraits can
      // exhaust Safari's page memory even without a WebGL map.
      for (const member of lightweight || cluster.isApproximate ? [] : cluster.members) {
        const src = getMemberImage(member);
        if (src) visibleImages.push({ src, name: member.name });
        if (visibleImages.length === MAX_CLUSTER_AVATARS) break;
      }
      return {
        ...cluster,
        key: cluster.members.map(member => member.id ?? `${member.name}:${member.lat}:${member.lng}`).join('|'),
        count: getRepresentedMemberCount(cluster.members),
        size: lightweight ? 14 / svgScale : cluster.members.length > 1 ? Math.min(34, 14 + Math.sqrt(cluster.members.length) * 4) : 10,
        visibleImages,
        hasNewMember: hasNewMember(cluster.members),
      };
    });

    return {
      // Panning moves the SVG group; its country paths and avatar previews do
      // not change. Keep that work out of pointer-move renders.
      countries: COUNTRY_FEATURES.map((country) => ({ id: country.id ?? country.properties?.name, path: path(country) ?? '' })),
      graticulePath: path(GRATICULE),
      markers: clusteredMarkers,
    };
  }, [sourceLocations, manualZoom, lightweight, svgScale]);

  const markerLayerRef = useSvgClusterAnimation(markers, `${category}:${darkMode}:${lightweight}`);

  const markerColor = CATEGORY_COLORS[category] ?? '#FF9900';
  const subject = ['cloud-clubs', 'user-groups'].includes(category) ? 'groups'
    : ['community-days', 'kiro-events', 'builder-events'].includes(category) ? 'events' : 'members';
  const ink = ['cloud-clubs', 'community-builders', 'aws-ambassadors', 'kiro-events'].includes(category) ? '#FFFFFF' : '#081018';
  const panelBg = darkMode ? 'rgba(10, 18, 27, 0.78)' : 'rgba(255, 255, 255, 0.86)';
  const panelBorder = darkMode ? 'rgba(62, 95, 123, 0.42)' : 'rgba(150, 179, 205, 0.7)';
  const oceanFill = darkMode ? '#091521' : '#edf7ff';
  const countryFill = darkMode ? 'rgba(59, 84, 110, 0.88)' : 'rgba(201, 220, 237, 0.95)';
  const countryStroke = darkMode ? 'rgba(120, 158, 191, 0.55)' : 'rgba(112, 146, 177, 0.72)';
  const gridStroke = darkMode ? 'rgba(118, 152, 184, 0.12)' : 'rgba(90, 124, 156, 0.12)';
  const controlBg = darkMode ? 'rgba(7, 16, 25, 0.72)' : 'rgba(255, 255, 255, 0.82)';

  function zoomIn() {
    setView(view => changeView(view, view.zoom * ZOOM_STEP));
  }

  function zoomOut() {
    setView(view => changeView(view, view.zoom / ZOOM_STEP));
  }

  function resetView() {
    setView(initialView());
  }

  useGlobeWheel(surfaceRef, deltaY => {
    setView(view => changeView(view, view.zoom - deltaY * WHEEL_ZOOM_SENSITIVITY));
  });
  function zoom(direction) {
    if (direction === 'in') zoomIn();
    else if (direction === 'out') zoomOut();
  }
  useGlobeZoom(zoomCommand, zoom);

  function handlePointerDown(event) {
    if (event.button !== 0 || event.target.closest('[data-map-control]') || pointers.current.size >= 2) return;
    const marker = event.target.closest('[data-marker-interactive]');
    if (!pointers.current.size) suppressClickRef.current = false;
    else suppressClickRef.current = true;
    pointers.current.set(event.pointerId, {
      x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY,
    });
    if (!marker || pointers.current.size === 2) {
      for (const id of pointers.current.keys()) event.currentTarget.setPointerCapture(id);
    }
  }

  function gesture(rect) {
    const [a, b = a] = pointers.current.values();
    return {
      x: ((a.x + b.x) / 2 - rect.left - rect.width / 2) / svgScale,
      y: ((a.y + b.y) / 2 - rect.top - rect.height / 2) / svgScale,
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  }

  function handlePointerMove(event) {
    const pointer = pointers.current.get(event.pointerId);
    if (!pointer) return;
    if (!suppressClickRef.current && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) <= 3) return;
    suppressClickRef.current = true;
    setIsDragging(true);
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
    const rect = svgRef.current.getBoundingClientRect();
    const from = gesture(rect);
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const to = gesture(rect);
    setView(view => changeView(view, view.zoom * to.distance / from.distance, from, to));
  }

  function finishPan(event) {
    if (event.type === 'lostpointercapture' && event.currentTarget.hasPointerCapture(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    if (!pointers.current.size) setIsDragging(false);
  }

  function selectMarker(marker, event) {
    previousView.current = pan;
    setView(view => focusMarker(view, marker));
    if (marker.isApproximate) {
      if (!event.detail) surfaceRef.current?.focus({ preventScroll: true });
      return;
    }
    if (marker.count > 1 && manualZoom < 4.5) return;
    onMarkerClick(markerClickSelection(marker, event));
  }

  return (
    <div className={`relative h-full w-full overflow-hidden ${darkMode ? 'aws-globe-bg-dark' : 'aws-globe-bg-light'}`}>
      <div className="aws-globe-pattern" />
      {!hideControls && <MapLayerControls layer={layer} onChange={setLayer} />}

      <div className="flat-map-layout relative z-10 flex items-center justify-center"
        data-controls={lightweight && !hideControls ? 'below' : 'overlay'}
        style={{ '--map-ratio': MAP_WIDTH / MAP_HEIGHT }}>
        <div
          className="flat-map-frame relative w-full overflow-hidden rounded-[28px]"
          ref={surfaceRef}
          {...globeKeyboardControls('Map controls')}
          onKeyDown={event => handleGlobeKey(event, {
            pan: (east, north) => setView(view => changeView(view, view.zoom, { x: 0, y: 0 }, { x: -east * 80, y: north * 80 })),
            zoom, reset: () => setView(initialView(flyToTarget)),
          })}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPan}
          onPointerCancel={finishPan}
          onLostPointerCapture={finishPan}
          style={{
            touchAction: 'none',
            overscrollBehavior: 'none',
            background: panelBg,
            border: `1px solid ${panelBorder}`,
            boxShadow: darkMode ? '0 28px 70px rgba(0, 0, 0, 0.38)' : '0 24px 60px rgba(86, 116, 145, 0.16)',
            backdropFilter: lightweight ? 'none' : 'blur(18px)',
            WebkitBackdropFilter: lightweight ? 'none' : 'blur(18px)',
            aspectRatio: lightweight ? undefined : `${MAP_WIDTH} / ${MAP_HEIGHT}`,
            cursor: isDragging ? 'grabbing' : 'grab',
          }}
        >
          <div
            className="absolute inset-0"
            style={{
              background: darkMode
                ? 'radial-gradient(circle at 15% 12%, rgba(255,153,0,0.12), transparent 0 18%), radial-gradient(circle at 80% 15%, rgba(0,161,201,0.14), transparent 0 20%), linear-gradient(180deg, rgba(8,15,23,0.98) 0%, rgba(11,24,36,0.98) 100%)'
                : 'radial-gradient(circle at 15% 12%, rgba(255,153,0,0.08), transparent 0 18%), radial-gradient(circle at 80% 15%, rgba(0,161,201,0.10), transparent 0 20%), linear-gradient(180deg, rgba(246,251,255,0.98) 0%, rgba(230,241,250,0.98) 100%)',
            }}
          />

          <svg ref={svgRef} viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className={`relative z-10 w-full ${lightweight ? 'block h-auto' : 'h-full'}`} style={{ userSelect: 'none', WebkitUserSelect: 'none' }} aria-label="Flat world map">
            {!lightweight && <defs>
              <filter id="flat-marker-glow" x="-200%" y="-200%" width="400%" height="400%">
                <feGaussianBlur stdDeviation="7" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>}

            <rect x="0" y="0" width={MAP_WIDTH} height={MAP_HEIGHT} fill={oceanFill} opacity="0.88" />

            <g ref={cameraRef}>
              {layer === 'Night' && <foreignObject width={MAP_WIDTH} height={MAP_HEIGHT} pointerEvents="none">
                <MapLayerCanvas pan={pan} layer={layer} locations={sourceLocations} />
              </foreignObject>}
            <g transform={`translate(${pan.x} ${pan.y})`}>
              {layer !== 'Night' && graticulePath && (
                <path
                  d={graticulePath}
                  fill="none"
                  stroke={gridStroke}
                  strokeWidth="0.8"
                  vectorEffect="non-scaling-stroke"
                />
              )}

              <g>
                {countries.map((country) => (
                  <path
                    key={country.id}
                    d={country.path}
                    pathLength="1"
                    className="map-country"
                    fill={layer === 'Night' ? 'transparent' : countryFill}
                    strokeOpacity={layer === 'Night' ? .45 : 1}
                    stroke={countryStroke}
                    strokeWidth="0.9"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </g>

              {layer === 'Heatmap' && <foreignObject x={-pan.x} y={-pan.y} width={MAP_WIDTH} height={MAP_HEIGHT} pointerEvents="none">
                <MapLayerCanvas pan={pan} layer={layer} locations={sourceLocations} />
              </foreignObject>}
              <g ref={markerLayerRef} display={layer === 'Heatmap' ? 'none' : undefined}>
              {markers.map((marker) => {
                const x = marker.x + pan.x;
                const y = marker.y + pan.y;
                if (!markerInViewport(x, y, MAP_WIDTH, MAP_HEIGHT, 80)) return null;
                const visibleImages = marker.visibleImages;
                const markerId = `${marker.lat}-${marker.lng}-${marker.members.length}`.replace(/[^a-zA-Z0-9_-]/g, '-');
                const singleAvatarSize = marker.size * 2.05;
                const clusterAvatarSize = Math.max(16, marker.size * 1.18);
                const clusterSpacing = clusterAvatarSize * 0.58;
                const stackWidth = visibleImages.length > 0
                  ? clusterAvatarSize + (visibleImages.length - 1) * clusterSpacing
                  : 0;
                const stackOffsetX = visibleImages.length > 1 ? stackWidth / 2 : clusterAvatarSize / 2;
                const badgeCount = Math.max(0, marker.members.length - visibleImages.length);
                const markerHasNewMember = marker.hasNewMember;
                const userGroupFlagUrl = !lightweight && !marker.isApproximate && category === 'user-groups'
                  ? getMemberCountryFlagUrl(marker.members[0])
                  : '';
                const flagSize = marker.size * 2;

                return (
                  <g key={marker.key} data-svg-cluster-key={marker.key} data-cluster-count={marker.count} transform={`translate(${marker.x} ${marker.y})`}>
                    {marker.isApproximate || (lightweight && marker.count > 1) || marker.members[0].clusterOnly ? (
                      <>
                        <circle r={22 / svgScale} fill={markerColor} stroke={darkMode ? '#FFFFFF' : '#0F1923'} strokeWidth={2 / svgScale} pointerEvents="none" />
                        <text y={1 / svgScale} textAnchor="middle" dominantBaseline="middle" fill={ink} fontSize={13 / svgScale} fontWeight="800" pointerEvents="none">{marker.count}</text>
                      </>
                    ) : userGroupFlagUrl ? (
                      <>
                        <circle
                          r={marker.size * 1.08}
                          fill={markerColor}
                          opacity="0.3"
                          filter={lightweight ? undefined : 'url(#flat-marker-glow)'}
                          pointerEvents="none"
                        />
                        <clipPath id={`flat-flag-clip-${markerId}`}>
                          <circle r={flagSize / 2} />
                        </clipPath>
                        <image
                          href={userGroupFlagUrl}
                          x={-flagSize / 2}
                          y={-flagSize / 2}
                          width={flagSize}
                          height={flagSize}
                          preserveAspectRatio="xMidYMid slice"
                          clipPath={`url(#flat-flag-clip-${markerId})`}
                          pointerEvents="none"
                        />
                        <circle
                          r={flagSize / 2}
                          fill="transparent"
                          stroke={markerColor}
                          strokeWidth="3"
                          pointerEvents="none"
                        />
                        {marker.members.length > 1 && (
                          <g transform={`translate(${marker.size * 0.72} ${marker.size * 0.72})`}>
                            <circle
                              r={Math.max(7, marker.size * 0.44)}
                              fill={markerColor}
                              stroke={darkMode ? '#09131c' : '#ffffff'}
                              strokeWidth="2"
                              pointerEvents="none"
                            />
                            <text
                              y="1"
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fill="#0F1923"
                              fontSize="8"
                              fontWeight="800"
                              pointerEvents="none"
                            >
                              +{marker.members.length - 1}
                            </text>
                          </g>
                        )}
                      </>
                    ) : visibleImages.length > 0 ? (
                      <>
                        <ellipse
                          cx={visibleImages.length > 1 ? -stackOffsetX / 2 + clusterAvatarSize / 2 : 0}
                          cy="0"
                          rx={visibleImages.length > 1 ? stackWidth * 0.56 : singleAvatarSize * 0.6}
                          ry={visibleImages.length > 1 ? clusterAvatarSize * 0.9 : singleAvatarSize * 0.6}
                          fill={markerColor}
                          opacity="0.22"
                          filter={lightweight ? undefined : 'url(#flat-marker-glow)'}
                          pointerEvents="none"
                        />
                        {visibleImages.length === 1 ? (
                          <>
                            <clipPath id={`flat-avatar-clip-${markerId}`}>
                              <circle r={singleAvatarSize / 2} />
                            </clipPath>
                            <image
                              href={visibleImages[0].src}
                              x={-singleAvatarSize / 2}
                              y={-singleAvatarSize / 2}
                              width={singleAvatarSize}
                              height={singleAvatarSize}
                              preserveAspectRatio="xMidYMid slice"
                              clipPath={`url(#flat-avatar-clip-${markerId})`}
                              pointerEvents="none"
                            />
                            <circle
                              r={singleAvatarSize / 2}
                              fill="transparent"
                              stroke={darkMode ? '#09131c' : '#ffffff'}
                              strokeWidth="2.5"
                              pointerEvents="none"
                            />
                          </>
                        ) : (
                          visibleImages.map((member, index) => {
                            const x = index * clusterSpacing - stackOffsetX;
                            return (
                              <g key={`${markerId}-${index}`} transform={`translate(${x} ${index % 2 === 0 ? -2 : 2})`}>
                                <clipPath id={`flat-avatar-clip-${markerId}-${index}`}>
                                  <circle r={clusterAvatarSize / 2} />
                                </clipPath>
                                <image
                                  href={member.src}
                                  x={-clusterAvatarSize / 2}
                                  y={-clusterAvatarSize / 2}
                                  width={clusterAvatarSize}
                                  height={clusterAvatarSize}
                                  preserveAspectRatio="xMidYMid slice"
                                  clipPath={`url(#flat-avatar-clip-${markerId}-${index})`}
                                  pointerEvents="none"
                                />
                                <circle
                                  r={clusterAvatarSize / 2}
                                  fill="transparent"
                                  stroke={darkMode ? '#09131c' : '#ffffff'}
                                  strokeWidth="2.2"
                                  pointerEvents="none"
                                />
                              </g>
                            );
                          })
                        )}
                        {badgeCount > 0 && (
                          <g transform={`translate(${stackOffsetX - clusterAvatarSize * 0.12} ${clusterAvatarSize * 0.45})`}>
                            <circle
                              r={clusterAvatarSize * 0.36}
                              fill={markerColor}
                              stroke={darkMode ? '#09131c' : '#ffffff'}
                              strokeWidth="2"
                              pointerEvents="none"
                            />
                            <text
                              y="1"
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fill="#0F1923"
                              fontSize="10"
                              fontWeight="800"
                              pointerEvents="none"
                            >
                              +{badgeCount}
                            </text>
                          </g>
                        )}
                      </>
                    ) : (
                      <>
                        {(() => {
                          const extraCount = Math.max(0, marker.members.length - 1);
                          const label = getMemberBadgeLabel(marker.members[0]);
                          return (
                            <>
                        <circle
                          r={marker.size * 0.88}
                          fill={markerColor}
                          opacity="0.28"
                          filter={lightweight ? undefined : 'url(#flat-marker-glow)'}
                          pointerEvents="none"
                        />
                        <circle
                          r={marker.size}
                          fill={markerColor}
                          stroke={darkMode ? '#09131c' : '#ffffff'}
                          strokeWidth="2.5"
                          pointerEvents="none"
                        />
                        <text
                          y="1"
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill={ink}
                          fontSize={lightweight ? 10 / svgScale : 9}
                          fontWeight="800"
                          letterSpacing="0.04em"
                          pointerEvents="none"
                        >
                          {label}
                        </text>
                        {extraCount > 0 && (
                          <g transform={`translate(${marker.size * 0.62} ${marker.size * 0.62})`}>
                            <circle
                              r={Math.max(7, marker.size * 0.44)}
                              fill={markerColor}
                              stroke={darkMode ? '#09131c' : '#ffffff'}
                              strokeWidth="2"
                              pointerEvents="none"
                            />
                            <text
                              y="1"
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fill="#0F1923"
                              fontSize="8"
                              fontWeight="800"
                              pointerEvents="none"
                            >
                              +{extraCount}
                            </text>
                          </g>
                        )}
                            </>
                          );
                        })()}
                      </>
                    )}
                    {markerHasNewMember && (
                      <g data-new-member-badge="true" pointerEvents="none" transform={lightweight
                        ? `scale(${1 / svgScale}) translate(11 -16)`
                        : `translate(${Math.max(marker.size, singleAvatarSize / 2, clusterAvatarSize / 2) + 10} -14)`}>
                        <rect
                          x="-15"
                          y="-8"
                          width="30"
                          height="16"
                          rx="8"
                          fill="#FF9900"
                          stroke={darkMode ? '#09131c' : '#ffffff'}
                          strokeWidth="2"
                          pointerEvents="none"
                        />
                        <text
                          y="1"
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill="#0F1923"
                          fontSize="8"
                          fontWeight="900"
                          letterSpacing="0.04em"
                          pointerEvents="none"
                        >
                          NEW
                        </text>
                      </g>
                    )}
                    <circle
                      r={marker.isApproximate ? 22 / svgScale : Math.max(22 / svgScale, marker.size + 12, singleAvatarSize * 0.8, clusterAvatarSize + 12)}
                      fill="transparent"
                      ref={element => registerLocation(element, marker)}
                      data-marker-interactive="true"
                      data-map-cluster={marker.isApproximate ? 'area' : undefined}
                      role="button"
                      tabIndex={markerInViewport(x, y, MAP_WIDTH, MAP_HEIGHT) ? 0 : -1}
                      aria-label={marker.isApproximate
                        ? `${marker.count} ${subject} in this area. Zoom in to explore.`
                        : marker.count === 1 ? marker.members[0].name : `${marker.count} ${subject} at this location`}
                      pointerEvents="all"
                      style={{ cursor: 'pointer' }}
                      onClick={event => { if (!event.detail || !suppressClickRef.current) selectMarker(marker, event); }}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          selectMarker(marker, event);
                        }
                      }}
                    />
                  </g>
                );
              })}
              </g>
            </g>
            </g>
          </svg>

          {!hideControls && (
            <>
              {!lightweight && <div
                className="pointer-events-none absolute left-5 top-5 rounded-full px-3 py-1 text-[11px] font-semibold tracking-[0.18em] uppercase"
                style={{
                  color: darkMode ? '#A7BDCF' : '#537190',
                  background: darkMode ? 'rgba(7, 16, 25, 0.62)' : 'rgba(255, 255, 255, 0.74)',
                  border: `1px solid ${panelBorder}`,
                  backdropFilter: 'blur(12px)',
                  WebkitBackdropFilter: 'blur(12px)',
                }}
              >
                Flat Map
              </div>}

              <div className={lightweight ? 'flat-map-buttons relative flex items-center justify-center gap-2 px-2 py-3' : 'absolute right-5 top-5 flex items-center gap-2'} style={{ zIndex: 20 }}>
                <div
                  data-map-control="true"
                  className="rounded-full px-3 py-1 text-[11px] font-semibold"
                  style={{
                    color: darkMode ? '#DCE7F0' : '#23415E',
                    background: controlBg,
                    border: `1px solid ${panelBorder}`,
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                  }}
                >
                  Zoom {manualZoom.toFixed(1)}x
                </div>
                <button
                  type="button"
                  data-map-control="true"
                  onClick={zoomOut}
                  className="h-9 w-9 rounded-full text-lg font-semibold"
                  style={{
                    color: darkMode ? '#DCE7F0' : '#23415E',
                    background: controlBg,
                    border: `1px solid ${panelBorder}`,
                  }}
                  aria-label="Zoom out flat map"
                >
                  -
                </button>
                <button
                  type="button"
                  data-map-control="true"
                  onClick={zoomIn}
                  className="h-9 w-9 rounded-full text-lg font-semibold"
                  style={{
                    color: darkMode ? '#DCE7F0' : '#23415E',
                    background: controlBg,
                    border: `1px solid ${panelBorder}`,
                  }}
                  aria-label="Zoom in flat map"
                >
                  +
                </button>
                <button
                  type="button"
                  data-map-control="true"
                  onClick={resetView}
                  className="rounded-full px-3 py-2 text-xs font-semibold"
                  style={{
                    color: darkMode ? '#DCE7F0' : '#23415E',
                    background: controlBg,
                    border: `1px solid ${panelBorder}`,
                  }}
                >
                  Reset
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
