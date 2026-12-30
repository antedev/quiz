import React, { useEffect, useRef, useState } from 'react';
import type { PortraitStepConfig } from '../../../shared/partyMechanics.ts';

interface PixelatedPortraitProps {
  src: string;
  alt: string;
  stepConfig: PortraitStepConfig;
  revealed: boolean;
}

/**
 * Ritar porträttet som tydlig retro-mosaik (pixling) via offscreen canvas med imageSmoothingEnabled = false.
 * Vid revealed fadas den knivskarpa originalbilden in ovanpå.
 * Faller automatiskt tillbaka på mild CSS-blur om en extern bild saknar CORS-stöd.
 */
export const PixelatedPortrait: React.FC<PixelatedPortraitProps> = ({
  src,
  alt,
  stepConfig,
  revealed,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [corsFailed, setCorsFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadedImg(null);
    setCorsFailed(false);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (active) setLoadedImg(img);
    };
    img.onerror = () => {
      if (active) setCorsFailed(true);
    };
    img.src = src;

    return () => {
      active = false;
    };
  }, [src]);

  useEffect(() => {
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
  }, [loadedImg, corsFailed, stepConfig.pixelCols]);

  const fillStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition: 'center 20%',
    transition: 'opacity 320ms ease, transform 320ms ease, filter 320ms ease',
  };

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#0f172a' }}>
      {!corsFailed && (
        <canvas
          ref={canvasRef}
          aria-hidden={revealed}
          style={{
            ...fillStyle,
            imageRendering: 'pixelated',
            opacity: revealed ? 0 : 1,
            transform: revealed ? 'scale(1)' : `scale(${stepConfig.scale})`,
          }}
        />
      )}
      <img
        src={src}
        alt={alt}
        style={
          corsFailed
            ? {
                ...fillStyle,
                filter: revealed ? 'blur(0px)' : `blur(${stepConfig.blurPx}px)`,
                transform: revealed ? 'scale(1)' : `scale(${stepConfig.scale})`,
              }
            : {
                ...fillStyle,
                opacity: revealed ? 1 : 0,
                transform: 'scale(1)',
              }
        }
      />
    </div>
  );
};
