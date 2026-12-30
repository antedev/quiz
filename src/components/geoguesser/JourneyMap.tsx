import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import L from 'leaflet';
import { loc, type Lang, type Person } from '../../types/person.ts';
import { escapeHtml, getSafePlaceName } from '../../engine/clues.ts';
import { haversineKm } from '../../engine/guessFeedback.ts';

export interface JourneyMapHandle {
  focusPerson: (person: Person) => void;
}

export interface TeamGhostGuessPin {
  person: Person;
  teamName: string;
  teamColor: string;
}

interface JourneyMapProps {
  currentPerson: Person;
  lang: Lang;
  isMobile: boolean;
  bottomOffsetPx?: number;
  rightPaddingPx?: number;
  isSolved: boolean;
  isSurrendered: boolean;
  wrongGuesses: Person[];
  showGhostPins: boolean;
  onToggleGhostPins: () => void;
  teamGhostGuesses?: TeamGhostGuessPin[];
  maskTeamGhostNames?: boolean;
  fitTeamGhosts?: boolean;
  hideControls?: boolean;
}

function getGeodesicPath(p1: [number, number], p2: [number, number], numPoints = 30): [number, number][] {
  const [lat1, lon1] = p1;
  const [lat2, lon2] = p2;

  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;

  const phi1 = lat1 * toRad;
  const lambda1 = lon1 * toRad;
  const phi2 = lat2 * toRad;
  const lambda2 = lon2 * toRad;

  const dLambda = lambda2 - lambda1;
  const dPhi = phi2 - phi1;

  const sinHalfDPhi = Math.sin(dPhi / 2);
  const sinHalfDLambda = Math.sin(dLambda / 2);
  const a = sinHalfDPhi * sinHalfDPhi + Math.cos(phi1) * Math.cos(phi2) * sinHalfDLambda * sinHalfDLambda;
  const d = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));

  if (d < 0.0001) {
    return [p1, p2];
  }

  const sinD = Math.sin(d);
  const points: [number, number][] = [];

  for (let i = 0; i <= numPoints; i++) {
    const f = i / numPoints;
    const A = Math.sin((1 - f) * d) / sinD;
    const B = Math.sin(f * d) / sinD;

    const x = A * Math.cos(phi1) * Math.cos(lambda1) + B * Math.cos(phi2) * Math.cos(lambda2);
    const y = A * Math.cos(phi1) * Math.sin(lambda1) + B * Math.cos(phi2) * Math.sin(lambda2);
    const z = A * Math.sin(phi1) + B * Math.sin(phi2);

    const phi = Math.atan2(z, Math.sqrt(x * x + y * y));
    const lambda = Math.atan2(y, x);

    points.push([phi * toDeg, lambda * toDeg]);
  }

  return points;
}

function createPinIcon(html: string): L.DivIcon {
  return L.divIcon({
    html,
    className: 'custom-geo-marker',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export const JourneyMap = forwardRef<JourneyMapHandle, JourneyMapProps>(
  (
    {
      currentPerson,
      lang,
      isMobile,
      bottomOffsetPx = 78,
      rightPaddingPx = 390,
      isSolved,
      isSurrendered,
      wrongGuesses,
      showGhostPins,
      onToggleGhostPins,
      teamGhostGuesses,
      maskTeamGhostNames = false,
      fitTeamGhosts = true,
      hideControls = false,
    },
    ref
  ) => {
    const isSv = lang === 'sv';
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const layerGroupRef = useRef<L.LayerGroup | null>(null);
    const ghostLayerGroupRef = useRef<L.LayerGroup | null>(null);
    const lastFittedKeyRef = useRef<string>('');

    useImperativeHandle(
      ref,
      () => ({
        focusPerson(person: Person) {
          const map = mapRef.current;
          if (!map) return;
          const b = person.birthPlace?.coord;
          const d = person.deathPlace?.coord;
          if (b && d && haversineKm(b, d) >= 10) {
            const bounds = L.latLngBounds([b, d]).pad(isMobile ? 0.65 : 0.8);
            map.fitBounds(bounds, {
              paddingTopLeft: isMobile ? [76, 88] : [70, 70],
              paddingBottomRight: isMobile ? [76, bottomOffsetPx + 28] : [rightPaddingPx, 70],
              maxZoom: 5.2,
              animate: true,
            });
          } else if (b) {
            map.setView(b, 5.0, { animate: true });
          } else if (d) {
            map.setView(d, 5.0, { animate: true });
          }
        },
      }),
      [isMobile, bottomOffsetPx, rightPaddingPx]
    );

    // Initiera Leaflet-kartan
    useEffect(() => {
      if (!mapContainerRef.current || mapRef.current) return;

      const map = L.map(mapContainerRef.current, {
        center: [48.8566, 2.3522],
        zoom: 4,
        zoomControl: false,
        minZoom: 2,
        maxZoom: 18,
        zoomSnap: 0.1,
        zoomDelta: 0.25,
        wheelPxPerZoomLevel: 180,
      });

      if (!hideControls) {
        L.control.zoom({ position: 'bottomleft' }).addTo(map);
      }

      const topoLayer = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri, DeLorme, USGS, NPS',
          maxZoom: 18,
        }
      );

      const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      });

      topoLayer.addTo(map);

      if (!hideControls) {
        L.control
          .layers(
            {
              '🗺️ Atlas (Esri)': topoLayer,
              '🌐 Standard (OSM)': osmLayer,
            },
            undefined,
            { position: 'bottomright' }
          )
          .addTo(map);
      }

      const ghostLayerGroup = L.layerGroup().addTo(map);
      const layerGroup = L.layerGroup().addTo(map);
      ghostLayerGroupRef.current = ghostLayerGroup;
      layerGroupRef.current = layerGroup;
      mapRef.current = map;

      let lastWidth = mapContainerRef.current?.clientWidth ?? 0;
      const resizeObserver =
        typeof ResizeObserver !== 'undefined' && mapContainerRef.current
          ? new ResizeObserver((entries) => {
              const width = entries[0]?.contentRect.width ?? 0;
              try {
                const m = mapRef.current;
                if (m && m.getContainer()?.isConnected) {
                  m.invalidateSize();
                  if (Math.abs(width - lastWidth) > 30) {
                    lastWidth = width;
                    lastFittedKeyRef.current = '';
                  }
                }
              } catch {}
            })
          : null;
      if (resizeObserver && mapContainerRef.current) {
        resizeObserver.observe(mapContainerRef.current);
      }

      const timer = setTimeout(() => {
        try {
          const m = mapRef.current;
          if (m && m.getContainer()?.isConnected) m.invalidateSize();
        } catch {}
      }, 150);

      return () => {
        clearTimeout(timer);
        resizeObserver?.disconnect();
        map.remove();
        mapRef.current = null;
      };
    }, []);

    useEffect(() => {
      const timer = setTimeout(() => {
        try {
          const m = mapRef.current;
          if (m && m.getContainer()?.isConnected) m.invalidateSize();
        } catch {}
      }, 60);
      return () => clearTimeout(timer);
    }, [isMobile, bottomOffsetPx, wrongGuesses.length, isSolved, isSurrendered]);

    // Rita målpersonens markörer och livsresa
    useEffect(() => {
      const map = mapRef.current;
      const layers = layerGroupRef.current;
      if (!map || !layers) return;

      layers.clearLayers();

      const birthCoord = currentPerson.birthPlace?.coord;
      const deathCoord = currentPerson.deathPlace?.coord;
      const isRevealed = isSolved || isSurrendered;

      const birthPlaceName = escapeHtml(
        getSafePlaceName(
          currentPerson.birthPlace,
          currentPerson,
          lang,
          isRevealed,
          isSv ? 'Födelseort' : 'Birthplace'
        )
      );
      const deathPlaceName = escapeHtml(
        getSafePlaceName(
          currentPerson.deathPlace,
          currentPerson,
          lang,
          isRevealed,
          isSv ? 'Dödsort' : 'Deathplace'
        )
      );

      const birthYear = currentPerson.birthDate.year;
      const deathYear = currentPerson.deathDate?.year;

      const fitKey = `${currentPerson.id}:${isMobile ? 'm' : 'd'}`;
      const shouldMoveCamera = lastFittedKeyRef.current !== fitKey;
      if (shouldMoveCamera) {
        lastFittedKeyRef.current = fitKey;
      }

      if (birthCoord && deathCoord) {
        const dist = haversineKm(birthCoord, deathCoord);

        if (dist < 8) {
          const mergedHtml = `
            <div class="geo-marker-container geo-marker-same geo-pos-above">
              <div class="geo-marker-pill">
                <span class="pin-icon">🏛️</span>
                <span class="pin-place">${birthPlaceName}</span>
                <span class="pin-year">${birthYear} – ${deathYear ?? (isSv ? 'nu levande' : 'alive')}</span>
              </div>
              <div class="geo-marker-tip"></div>
              <div class="geo-marker-dot"></div>
            </div>
          `;
          L.marker(birthCoord, { icon: createPinIcon(mergedHtml) }).addTo(layers);
          if (shouldMoveCamera) {
            map.setView(birthCoord, isMobile ? 4.5 : 5.0, { animate: true });
          }
        } else {
          const birthHtml = `
            <div class="geo-marker-container geo-marker-birth geo-pos-above">
              <div class="geo-marker-pill">
                <span class="pin-icon">🐣</span>
                <span class="pin-place">${birthPlaceName}</span>
                <span class="pin-year">${birthYear}</span>
              </div>
              <div class="geo-marker-tip"></div>
              <div class="geo-marker-dot"></div>
            </div>
          `;
          L.marker(birthCoord, { icon: createPinIcon(birthHtml) }).addTo(layers);

          const deathBelow = isMobile && dist < 180;
          const deathHtml = deathBelow
            ? `
            <div class="geo-marker-container geo-marker-death geo-pos-below">
              <div class="geo-marker-dot"></div>
              <div class="geo-marker-tip"></div>
              <div class="geo-marker-pill">
                <span class="pin-icon">🪦</span>
                <span class="pin-place">${deathPlaceName}</span>
                <span class="pin-year">${deathYear ?? (isSv ? 'nu' : 'now')}</span>
              </div>
            </div>
          `
            : `
            <div class="geo-marker-container geo-marker-death geo-pos-above">
              <div class="geo-marker-pill">
                <span class="pin-icon">🪦</span>
                <span class="pin-place">${deathPlaceName}</span>
                <span class="pin-year">${deathYear ?? (isSv ? 'nu' : 'now')}</span>
              </div>
              <div class="geo-marker-tip"></div>
              <div class="geo-marker-dot"></div>
            </div>
          `;
          L.marker(deathCoord, { icon: createPinIcon(deathHtml) }).addTo(layers);

          const curvePoints = getGeodesicPath(birthCoord, deathCoord);
          L.polyline(curvePoints, {
            color: '#c59b27',
            weight: 3.5,
            dashArray: '8, 8',
            opacity: 0.85,
          }).addTo(layers);

          if (shouldMoveCamera) {
            const bounds = L.latLngBounds([birthCoord, deathCoord]).pad(isMobile ? 0.65 : 0.8);
            map.fitBounds(bounds, {
              paddingTopLeft: isMobile ? [76, 88] : [70, 70],
              paddingBottomRight: isMobile ? [76, bottomOffsetPx + 28] : [rightPaddingPx, 70],
              maxZoom: isMobile ? 4.8 : 5.2,
              animate: true,
            });
          }
        }
      } else if (birthCoord) {
        const birthHtml = `
          <div class="geo-marker-container geo-marker-birth geo-pos-above">
            <div class="geo-marker-pill">
              <span class="pin-icon">🐣</span>
              <span class="pin-place">${birthPlaceName}</span>
              <span class="pin-year">${birthYear}</span>
            </div>
            <div class="geo-marker-tip"></div>
            <div class="geo-marker-dot"></div>
          </div>
        `;
        L.marker(birthCoord, { icon: createPinIcon(birthHtml) }).addTo(layers);
        if (shouldMoveCamera) {
          map.setView(birthCoord, isMobile ? 4.3 : 4.8, { animate: true });
        }
      } else if (deathCoord) {
        const deathHtml = `
          <div class="geo-marker-container geo-marker-death geo-pos-above">
            <div class="geo-marker-pill">
              <span class="pin-icon">🪦</span>
              <span class="pin-place">${deathPlaceName}</span>
              <span class="pin-year">${deathYear ?? (isSv ? 'nu' : 'now')}</span>
            </div>
            <div class="geo-marker-tip"></div>
            <div class="geo-marker-dot"></div>
          </div>
        `;
        L.marker(deathCoord, { icon: createPinIcon(deathHtml) }).addTo(layers);
        if (shouldMoveCamera) {
          map.setView(deathCoord, isMobile ? 4.3 : 4.8, { animate: true });
        }
      } else if (shouldMoveCamera) {
        map.setView([35, 15], 3, { animate: true });
      }
    }, [currentPerson, lang, isSv, isMobile, isSolved, isSurrendered]);

    const ghostRenderKey = teamGhostGuesses && teamGhostGuesses.length > 0
      ? `team:${maskTeamGhostNames ? 'm' : 'f'}:${fitTeamGhosts ? 'fit' : 'lock'}:${teamGhostGuesses.map((g) => `${g.teamName}:${g.teamColor}:${g.person.id}`).join('|')}`
      : showGhostPins && wrongGuesses.length > 0
      ? `solo:${wrongGuesses.map((p) => p.id).join('|')}`
      : 'none';

    // Rita spökmarkörer (Ghost Pins) – både lagets egna och flerlags-gissningar på storskärmen
    useEffect(() => {
      const ghostLayers = ghostLayerGroupRef.current;
      const map = mapRef.current;
      if (!ghostLayers) return;

      ghostLayers.clearLayers();
      const hasTeamGhosts = Boolean(teamGhostGuesses && teamGhostGuesses.length > 0);
      if (!hasTeamGhosts && (!showGhostPins || wrongGuesses.length === 0)) return;

      const placedGhostCoords: [number, number][] = [];

      const getGhostSlot = (coord: [number, number]): number => {
        const nearby = placedGhostCoords.filter((c) => haversineKm(coord, c) < 18).length;
        placedGhostCoords.push(coord);
        return nearby;
      };

      const buildGhostMarkerHtml = (
        name: string,
        placeStr: string,
        yearStr: string,
        slot: number,
        teamBadge?: { teamName: string; teamColor: string }
      ): string => {
        const isTier2 = slot === 1;
        const isTier3 = slot >= 2;
        const tierClass = isTier3 ? 'geo-pos-tier3' : isTier2 ? 'geo-pos-tier2' : '';
        const stemHtml = isTier2 || isTier3 ? '<div class="geo-marker-stem"></div>' : '';

        if (teamBadge) {
          const safeTeam = escapeHtml(teamBadge.teamName);
          const safeColor = escapeHtml(teamBadge.teamColor);
          if (maskTeamGhostNames) {
            return `
              <div class="geo-marker-container geo-marker-ghost geo-marker-pop geo-pos-below ${tierClass}">
                <div class="geo-marker-dot" style="background:${safeColor};box-shadow:0 0 0 3px ${safeColor}44;"></div>
                ${stemHtml}
                <div class="geo-marker-tip" style="border-top-color:${safeColor};"></div>
                <div class="geo-marker-pill" style="background:#0f172a;border:2px solid ${safeColor};">
                  <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:${safeColor};flex-shrink:0;"></span>
                  <span style="font-weight:800;color:#fff;">👻 ${safeTeam}</span>
                </div>
              </div>
            `;
          }
          return `
            <div class="geo-marker-container geo-marker-ghost geo-pos-below ${tierClass}">
              <div class="geo-marker-dot" style="background:${safeColor};box-shadow:0 0 0 3px ${safeColor}44;"></div>
              ${stemHtml}
              <div class="geo-marker-tip" style="border-top-color:${safeColor};"></div>
              <div class="geo-marker-pill" style="background:#0f172a;border:2px solid ${safeColor};">
                <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:${safeColor};flex-shrink:0;"></span>
                <span style="font-weight:800;color:#fff;">${safeTeam}:</span>
                <span class="pin-place">${name}${placeStr ? ` ${placeStr}` : ''}</span>
                <span class="pin-year">${yearStr}</span>
              </div>
            </div>
          `;
        }

        return `
          <div class="geo-marker-container geo-marker-ghost geo-pos-below ${tierClass}">
            <div class="geo-marker-dot"></div>
            ${stemHtml}
            <div class="geo-marker-tip"></div>
            <div class="geo-marker-pill">
              <span class="pin-icon">👻</span>
              <span class="pin-place">${name}${placeStr ? ` ${placeStr}` : ''}</span>
              <span class="pin-year">${yearStr}</span>
            </div>
          </div>
        `;
      };

      const items: Array<{ person: Person; teamBadge?: { teamName: string; teamColor: string } }> = hasTeamGhosts
        ? teamGhostGuesses!.map((g) => ({
            person: g.person,
            teamBadge: { teamName: g.teamName, teamColor: g.teamColor },
          }))
        : wrongGuesses.map((person) => ({ person }));

      const allCoords: [number, number][] = [];
      if (currentPerson.birthPlace?.coord) allCoords.push(currentPerson.birthPlace.coord);
      if (currentPerson.deathPlace?.coord) allCoords.push(currentPerson.deathPlace.coord);

      for (const { person: gp, teamBadge } of items) {
        const gName = escapeHtml(loc(gp.name, lang, isSv ? 'Gissning' : 'Guess'));
        const gBirthCoord = gp.birthPlace?.coord;
        const gDeathCoord = gp.deathPlace?.coord;
        const gBirthPlace = escapeHtml(loc(gp.birthPlace?.name, lang, ''));
        const gDeathPlace = escapeHtml(loc(gp.deathPlace?.name, lang, ''));
        const gBirthYear = gp.birthDate.year;
        const gDeathYear = gp.deathDate?.year;
        const lineColor = teamBadge?.teamColor ?? '#64748b';

        if (gBirthCoord) allCoords.push(gBirthCoord);
        if (gDeathCoord) allCoords.push(gDeathCoord);

        if (gBirthCoord && gDeathCoord) {
          const dist = haversineKm(gBirthCoord, gDeathCoord);
          if (dist < 10) {
            const slot = getGhostSlot(gBirthCoord);
            const placeStr = gBirthPlace ? `· ${gBirthPlace}` : '';
            const yearStr = `${gBirthYear}–${gDeathYear ?? (isSv ? 'nu' : 'now')}`;
            L.marker(gBirthCoord, {
              icon: createPinIcon(buildGhostMarkerHtml(gName, placeStr, yearStr, slot, teamBadge)),
            }).addTo(ghostLayers);
          } else {
            const birthSlot = getGhostSlot(gBirthCoord);
            const birthHtml = buildGhostMarkerHtml(
              gName,
              gBirthPlace ? `(${gBirthPlace})` : '',
              `🐣 ${gBirthYear}`,
              birthSlot,
              teamBadge
            );
            L.marker(gBirthCoord, { icon: createPinIcon(birthHtml) }).addTo(ghostLayers);

            const deathSlot = getGhostSlot(gDeathCoord);
            const deathHtml = buildGhostMarkerHtml(
              gName,
              gDeathPlace ? `(${gDeathPlace})` : '',
              `🪦 ${gDeathYear ?? (isSv ? 'nu' : 'now')}`,
              deathSlot,
              teamBadge
            );
            L.marker(gDeathCoord, { icon: createPinIcon(deathHtml) }).addTo(ghostLayers);

            L.polyline(getGeodesicPath(gBirthCoord, gDeathCoord), {
              color: lineColor,
              weight: teamBadge ? 2.5 : 2,
              dashArray: '4, 6',
              opacity: teamBadge ? 0.72 : 0.65,
            }).addTo(ghostLayers);
          }
        } else if (gBirthCoord) {
          const slot = getGhostSlot(gBirthCoord);
          const html = buildGhostMarkerHtml(
            gName,
            gBirthPlace ? `· ${gBirthPlace}` : '',
            `${gBirthYear}–${gDeathYear ?? (isSv ? 'nu' : 'now')}`,
            slot,
            teamBadge
          );
          L.marker(gBirthCoord, { icon: createPinIcon(html) }).addTo(ghostLayers);
        } else if (gDeathCoord) {
          const slot = getGhostSlot(gDeathCoord);
          const html = buildGhostMarkerHtml(
            gName,
            gDeathPlace ? `· ${gDeathPlace}` : '',
            `${gBirthYear}–${gDeathYear ?? (isSv ? 'nu' : 'now')}`,
            slot,
            teamBadge
          );
          L.marker(gDeathCoord, { icon: createPinIcon(html) }).addTo(ghostLayers);
        }
      }

      if (hasTeamGhosts && fitTeamGhosts && map && allCoords.length >= 2) {
        const bounds = L.latLngBounds(allCoords).pad(0.35);
        map.fitBounds(bounds, {
          paddingTopLeft: [50, 90],
          paddingBottomRight: [rightPaddingPx, 60],
          maxZoom: 5.2,
          animate: true,
        });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ghostRenderKey, currentPerson.id, lang, isSv, rightPaddingPx]);

    return (
      <div
        style={
          isMobile
            ? ({
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                '--map-bottom-offset': `${bottomOffsetPx}px`,
              } as React.CSSProperties)
            : {
                position: 'relative',
                width: '100%',
                height: '100%',
              }
        }
      >
        <div
          ref={mapContainerRef}
          style={{
            width: '100%',
            height: '100%',
            zIndex: 1,
          }}
        />

        {!hideControls && wrongGuesses.length > 0 && !isSolved && !isSurrendered && (
          <button
            type="button"
            onClick={onToggleGhostPins}
            className="map-ghost-toggle"
            style={{
              position: 'absolute',
              left: isMobile ? '10px' : '54px',
              bottom: isMobile ? `${bottomOffsetPx + 8}px` : '22px',
              minHeight: isMobile ? '38px' : undefined,
              zIndex: 900,
              background: showGhostPins ? 'rgba(255, 255, 255, 0.94)' : 'rgba(248, 250, 252, 0.85)',
              backdropFilter: 'blur(8px)',
              border: '1px solid var(--border-color)',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.14)',
              borderRadius: '999px',
              padding: isMobile ? '6px 12px' : '5px 11px',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: isMobile ? '0.78rem' : '0.75rem',
              fontWeight: 700,
              color: showGhostPins ? '#1e293b' : '#64748b',
              cursor: 'pointer',
            }}
            title={isSv ? 'Visa/dölj felgissade personer på kartan' : 'Show/hide wrong guesses on map'}
          >
            <span>👻</span>
            <span>
              {showGhostPins
                ? isSv
                  ? 'Spöknålar: På'
                  : 'Ghost pins: On'
                : isSv
                ? 'Spöknålar: Av'
                : 'Ghost pins: Off'}
            </span>
          </button>
        )}
      </div>
    );
  }
);

JourneyMap.displayName = 'JourneyMap';
