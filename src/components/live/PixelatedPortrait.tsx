import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PortraitStepConfig } from '../../../shared/partyMechanics.ts';

interface PixelatedPortraitProps {
  src: string;
  alt: string;
  stepConfig: PortraitStepConfig;
  revealed: boolean;
}

/**
 * Ritar porträttet som tydlig retro-mosaik (pixling) via offscreen canvas med imageSmoothingEnabled = false.
 * Originalbilden (<img>) monteras aldrig i DOM:en förrän revealed === true, så att varken
 * cache-kollisioner eller bild-transitions kan visa ett opixlat porträtt i förväg.
 * Faller automatiskt tillbaka på kraftig, statisk CSS-blur om en extern bild saknar CORS-stöd.
 */
export const PixelatedPortrait: React.FC<PixelatedPortraitProps> = ({
  src,
  alt,
  stepConfig,
  revealed,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const revealImgRef = useRef<HTMLImageElement | null>(null);
  const [loadedState, setLoadedState] = useState<{ src: string; img: HTMLImageElement } | null>(null);
  const [drawnSrc, setDrawnSrc] = useState<string | null>(null);
  const [corsFailedSrc, setCorsFailedSrc] = useState<string | null>(null);
  const [fallbackLoaded, setFallbackLoaded] = useState(false);
  const [revealImgReady, setRevealImgReady] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadedState(null);
    setDrawnSrc(null);
    setCorsFailedSrc(null);
    setFallbackLoaded(false);
    setRevealImgReady(false);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (active) setLoadedState({ src, img });
    };
    img.onerror = () => {
      if (active) setCorsFailedSrc(src);
    };
    img.src = src;

    return () => {
      active = false;
    };
  }, [src]);

  const corsFailed = corsFailedSrc === src;
  const loadedImg = loadedState?.src === src ? loadedState.img : null;

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImg || corsFailed) return;

    const cols = Math.max(8, stepConfig.pixelCols);
    const outW = 360;
    const outH = 480;
    const rows = Math.max(10, Math.round((cols * outH) / outW));

    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgRatio = loadedImg.naturalWidth / Math.max(1, loadedImg.naturalHeight);
    const boxRatio = outW / outH;
    let sx = 0;
    let sy = 0;
    let sw = loadedImg.naturalWidth;
    let sh = loadedImg.naturalHeight;

    if (imgRatio > boxRatio) {
      sw = loadedImg.naturalHeight * boxRatio;
      sx = (loadedImg.naturalWidth - sw) / 2;
    } else {
      sh = loadedImg.naturalWidth / boxRatio;
      sy = (loadedImg.naturalHeight - sh) * 0.2;
    }

    const tiny = document.createElement('canvas');
    tiny.width = cols;
    tiny.height = rows;
    const tinyCtx = tiny.getContext('2d');
    if (!tinyCtx) return;

    tinyCtx.imageSmoothingEnabled = true;
    tinyCtx.drawImage(loadedImg, sx, sy, sw, sh, 0, 0, cols, rows);

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(tiny, 0, 0, cols, rows, 0, 0, outW, outH);

    setDrawnSrc(src);
  }, [loadedImg, corsFailed, stepConfig.pixelCols, src]);

  useEffect(() => {
    if (!revealed) {
      setRevealImgReady(false);
      return;
    }
    const el = revealImgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setRevealImgReady(true);
    }
  }, [revealed, src]);

  const baseFillStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition: 'center 20%',
  };

  const isCanvasVisible = !corsFailed && drawnSrc === src && !revealed;
  const isFallbackVisible = corsFailed && fallbackLoaded && !revealed;
  const showPlaceholder = !revealed && !isCanvasVisible && !isFallbackVisible;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#0f172a' }}>
      {showPlaceholder && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'rgba(148, 163, 184, 0.45)',
            fontSize: '3.2rem',
            fontWeight: 900,
            userSelect: 'none',
          }}
        >
          ?
        </div>
      )}

      {!corsFailed && (
        <canvas
          ref={canvasRef}
          aria-hidden={revealed}
          style={{
            ...baseFillStyle,
            imageRendering: 'pixelated',
            opacity: isCanvasVisible ? 1 : 0,
            transform: revealed ? 'scale(1)' : `scale(${stepConfig.scale})`,
            transition: 'opacity 260ms ease, transform 320ms ease',
          }}
        />
      )}

      {corsFailed && !revealed && (
        <img
          key={`fallback-${src}`}
          src={src}
          alt={alt}
          onLoad={() => setFallbackLoaded(true)}
          style={{
            ...baseFillStyle,
            filter: `blur(${Math.max(18, stepConfig.blurPx * 1.6)}px)`,
            transform: `scale(${Math.max(1.12, stepConfig.scale * 1.08)})`,
            opacity: fallbackLoaded ? 1 : 0,
            transition: 'opacity 220ms ease',
          }}
        />
      )}

      {revealed && (
        <img
          key="revealed"
          ref={revealImgRef}
          src={src}
          alt={alt}
          onLoad={() => setRevealImgReady(true)}
          style={{
            ...baseFillStyle,
            opacity: revealImgReady ? 1 : 0,
            transform: 'scale(1)',
            transition: 'opacity 280ms ease',
          }}
        />
      )}
    </div>
  );
};
