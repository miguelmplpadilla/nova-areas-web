import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import mannequinBackgroundImage from "./Images/SkinMannequin.png";
import mannequinCutoutImage from "./Images/SkinMannequinCutout.png";
import { SKIN_ACCESSORY_MAX_SCALE, SKIN_ACCESSORY_MIN_SCALE } from "./storage";

export type AccessoryTransform = { offsetX: number; offsetY: number; scale: number; rotation: number };

// translate en % se calcula sobre el tamaño de la propia capa, que ocupa todo el maniqui,
// asi que la posicion es la misma en el editor y en el escenario aunque tengan distinto tamaño.
export function getAccessoryTransformStyle(t: AccessoryTransform): CSSProperties {
  const r = t.rotation || 0;
  return { transform: `translate(${t.offsetX}%, ${t.offsetY}%) scale(${t.scale})${r ? ` rotate(${r}deg)` : ""}` };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

type AccessoryPlacementEditorProps = {
  imageFront: string | null;
  imageBack: string | null;
  transform: AccessoryTransform;
  onChange: (transform: AccessoryTransform) => void;
};

// Rectangulo en fracciones (0-1) de la caja del maniqui.
type FractionRect = { x0: number; y0: number; x1: number; y1: number };

type Corner = "nw" | "ne" | "sw" | "se";

const MANNEQUIN_ASPECT = 1692 / 2000;
const FULL_RECT: FractionRect = { x0: 0, y0: 0, x1: 1, y1: 1 };
const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];

type PlacementDrag =
  | { kind: "move"; pointerId: number; startX: number; startY: number; origin: AccessoryTransform }
  | {
      kind: "resize";
      pointerId: number;
      origin: AccessoryTransform;
      // Esquina opuesta (fija) en fracciones sin transformar y su posicion en pantalla (px dentro del lienzo).
      anchor: { x: number; y: number };
      anchorPx: { x: number; y: number };
      diagonalPx: { x: number; y: number };
    }
  | {
      kind: "rotate";
      pointerId: number;
      origin: AccessoryTransform;
      // Centro del accesorio en px dentro del lienzo para calcular el angulo.
      centerPx: { x: number; y: number };
      startAngle: number;
    };

function loadImageElement(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("No se pudo cargar la imagen"));
    image.src = source;
  });
}

// Zona visible (pixeles no transparentes) de una imagen dibujada con object-fit: contain en la caja del maniqui.
async function getVisibleRect(source: string): Promise<FractionRect> {
  const image = await loadImageElement(source);
  const imageAspect = image.naturalWidth / image.naturalHeight;
  const widthFraction = imageAspect > MANNEQUIN_ASPECT ? 1 : imageAspect / MANNEQUIN_ASPECT;
  const heightFraction = imageAspect > MANNEQUIN_ASPECT ? MANNEQUIN_ASPECT / imageAspect : 1;
  const left = (1 - widthFraction) / 2;
  const top = (1 - heightFraction) / 2;
  let content: FractionRect = FULL_RECT;

  try {
    const sampleScale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * sampleScale));
    const height = Math.max(1, Math.round(image.naturalHeight * sampleScale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context) {
      context.drawImage(image, 0, 0, width, height);
      const { data } = context.getImageData(0, 0, width, height);
      let minX = width;
      let minY = height;
      let maxX = -1;
      let maxY = -1;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (data[(y * width + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX >= 0) content = { x0: minX / width, y0: minY / height, x1: (maxX + 1) / width, y1: (maxY + 1) / height };
    }
  } catch {
    // Imagen sin permiso CORS para leer pixeles: se usa la imagen completa.
  }

  return {
    x0: left + content.x0 * widthFraction,
    y0: top + content.y0 * heightFraction,
    x1: left + content.x1 * widthFraction,
    y1: top + content.y1 * heightFraction,
  };
}

function useVisibleRect(imageFront: string | null, imageBack: string | null) {
  const [rect, setRect] = useState<FractionRect>(FULL_RECT);

  useEffect(() => {
    let isCancelled = false;
    const sources = [imageFront, imageBack].filter((source): source is string => Boolean(source));
    Promise.all(sources.map((source) => getVisibleRect(source).catch(() => FULL_RECT))).then((rects) => {
      if (isCancelled || rects.length === 0) return;
      setRect({
        x0: Math.min(...rects.map((r) => r.x0)),
        y0: Math.min(...rects.map((r) => r.y0)),
        x1: Math.max(...rects.map((r) => r.x1)),
        y1: Math.max(...rects.map((r) => r.y1)),
      });
    });
    return () => {
      isCancelled = true;
    };
  }, [imageFront, imageBack]);

  return rect;
}

// Posicion en fraccion de la caja tras aplicar translate(offset%) scale(scale) con origen en el centro.
function applyTransform(value: number, offsetPercent: number, scale: number) {
  return 0.5 + (value - 0.5) * scale + offsetPercent / 100;
}

export function AccessoryPlacementEditor({ imageFront, imageBack, transform, onChange }: AccessoryPlacementEditorProps) {
  const dragRef = useRef<PlacementDrag | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const latestRef = useRef({ transform, onChange });
  latestRef.current = { transform, onChange };
  const visibleRect = useVisibleRect(imageFront, imageBack);
  const transformStyle = getAccessoryTransformStyle(transform);
  const { offsetX, offsetY, scale } = transform;
  const rotation = transform.rotation || 0;

  const frame = {
    left: applyTransform(visibleRect.x0, offsetX, scale) * 100,
    top: applyTransform(visibleRect.y0, offsetY, scale) * 100,
    right: applyTransform(visibleRect.x1, offsetX, scale) * 100,
    bottom: applyTransform(visibleRect.y1, offsetY, scale) * 100,
  };
  // Centro de la imagen transformada (punto alrededor del cual rota CSS con transform-origin: center).
  const frameCenterX = applyTransform(0.5, offsetX, scale) * 100;
  const frameCenterY = applyTransform(0.5, offsetY, scale) * 100;

  // Listener nativo (no pasivo) para que la rueda haga zoom sin desplazar el modal.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { transform: current, onChange: change } = latestRef.current;
      const factor = event.deltaY < 0 ? 1.05 : 1 / 1.05;
      change({ ...current, scale: clamp(current.scale * factor, SKIN_ACCESSORY_MIN_SCALE, SKIN_ACCESSORY_MAX_SCALE) });
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, []);

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const canvas = event.currentTarget;
    canvas.setPointerCapture(event.pointerId);
    const target = event.target as HTMLElement;
    const corner = target.dataset.corner as Corner | undefined;
    const isRotateHandle = target.dataset.role === "rotate";

    if (isRotateHandle) {
      const box = canvas.getBoundingClientRect();
      const centerPx = {
        x: applyTransform(0.5, offsetX, scale) * box.width,
        y: applyTransform(0.5, offsetY, scale) * box.height,
      };
      const pointerX = event.clientX - box.left;
      const pointerY = event.clientY - box.top;
      const startAngle = Math.atan2(pointerY - centerPx.y, pointerX - centerPx.x) * (180 / Math.PI);
      dragRef.current = { kind: "rotate", pointerId: event.pointerId, origin: transform, centerPx, startAngle };
      return;
    }

    if (!corner) {
      dragRef.current = { kind: "move", pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: transform };
      return;
    }

    const box = canvas.getBoundingClientRect();
    const dragged = {
      x: corner.endsWith("w") ? visibleRect.x0 : visibleRect.x1,
      y: corner.startsWith("n") ? visibleRect.y0 : visibleRect.y1,
    };
    const anchor = {
      x: corner.endsWith("w") ? visibleRect.x1 : visibleRect.x0,
      y: corner.startsWith("n") ? visibleRect.y1 : visibleRect.y0,
    };
    const toPx = (point: { x: number; y: number }) => ({
      x: applyTransform(point.x, offsetX, scale) * box.width,
      y: applyTransform(point.y, offsetY, scale) * box.height,
    });
    const anchorPx = toPx(anchor);
    const draggedPx = toPx(dragged);

    dragRef.current = {
      kind: "resize",
      pointerId: event.pointerId,
      origin: transform,
      anchor,
      anchorPx,
      diagonalPx: { x: draggedPx.x - anchorPx.x, y: draggedPx.y - anchorPx.y },
    };
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const box = event.currentTarget.getBoundingClientRect();

    if (drag.kind === "move") {
      onChange({
        ...drag.origin,
        offsetX: clamp(drag.origin.offsetX + ((event.clientX - drag.startX) / box.width) * 100, -100, 100),
        offsetY: clamp(drag.origin.offsetY + ((event.clientY - drag.startY) / box.height) * 100, -100, 100),
      });
      return;
    }

    if (drag.kind === "rotate") {
      const pointerX = event.clientX - box.left;
      const pointerY = event.clientY - box.top;
      const currentAngle = Math.atan2(pointerY - drag.centerPx.y, pointerX - drag.centerPx.x) * (180 / Math.PI);
      const delta = currentAngle - drag.startAngle;
      let nextRotation = (((drag.origin.rotation || 0) + delta) % 360 + 360) % 360;
      // Snap a 0 cuando esta cerca para facilitar volver al angulo original.
      if (nextRotation > 355 || nextRotation < 5) nextRotation = 0;
      onChange({ ...drag.origin, rotation: Math.round(nextRotation) });
      return;
    }

    // Escala uniforme: se proyecta el puntero sobre la diagonal esquina fija -> esquina arrastrada.
    const pointer = { x: event.clientX - box.left - drag.anchorPx.x, y: event.clientY - box.top - drag.anchorPx.y };
    const diagonalLengthSquared = drag.diagonalPx.x ** 2 + drag.diagonalPx.y ** 2;
    if (diagonalLengthSquared < 1) return;
    const ratio = (pointer.x * drag.diagonalPx.x + pointer.y * drag.diagonalPx.y) / diagonalLengthSquared;
    const nextScale = clamp(drag.origin.scale * ratio, SKIN_ACCESSORY_MIN_SCALE, SKIN_ACCESSORY_MAX_SCALE);
    // Se recalcula el desplazamiento para que la esquina opuesta no se mueva.
    const anchorFraction = { x: drag.anchorPx.x / box.width, y: drag.anchorPx.y / box.height };

    onChange({
      ...drag.origin,
      scale: nextScale,
      offsetX: clamp((anchorFraction.x - 0.5 - (drag.anchor.x - 0.5) * nextScale) * 100, -100, 100),
      offsetY: clamp((anchorFraction.y - 0.5 - (drag.anchor.y - 0.5) * nextScale) * 100, -100, 100),
    });
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  }

  return (
      <div
        className="skinCreatorLayers skinAccessoryPlacementCanvas"
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <img className="skinCreatorLayer" src={mannequinBackgroundImage} alt="" draggable={false} />
        {imageBack && <img className="skinCreatorLayer" style={transformStyle} src={imageBack} alt="" draggable={false} />}
        <img className="skinCreatorLayer" src={mannequinCutoutImage} alt="" draggable={false} />
        {imageFront && <img className="skinCreatorLayer" style={transformStyle} src={imageFront} alt="" draggable={false} />}
        <div
          className="skinAccessoryFrameWrapper"
          style={{
            left: `${frame.left}%`,
            top: `${frame.top}%`,
            width: `${frame.right - frame.left}%`,
            height: `${frame.bottom - frame.top}%`,
            transformOrigin: `${((frameCenterX - frame.left) / (frame.right - frame.left)) * 100}% ${((frameCenterY - frame.top) / (frame.bottom - frame.top)) * 100}%`,
            transform: rotation ? `rotate(${rotation}deg)` : undefined,
          }}
        >
          <div className="skinAccessoryFrame">
            {CORNERS.map((corner) => (
              <span key={corner} className={`skinAccessoryHandle ${corner}`} data-corner={corner} />
            ))}
            <span className="skinAccessoryRotateHandle" data-role="rotate" />
          </div>
        </div>
      </div>
  );
}

type AccessoryPlacementModalProps = {
  l: (value: string) => string;
  imageFront: string | null;
  imageBack: string | null;
  initialTransform: AccessoryTransform;
  onApply: (transform: AccessoryTransform) => void;
  onCancel: () => void;
};

// Modal solo con el maniqui para colocar el accesorio. Los cambios no se aplican al formulario hasta pulsar "Aplicar".
export function AccessoryPlacementModal({
  l,
  imageFront,
  imageBack,
  initialTransform,
  onApply,
  onCancel,
}: AccessoryPlacementModalProps) {
  const [draft, setDraft] = useState<AccessoryTransform>(initialTransform);

  return (
    <div className="modalBackdrop skinPlacementBackdrop" onMouseDown={onCancel}>
      <div className="modalPanel skinPlacementModal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modalHeader">
          <h2>{l("Posicion y tamaño")}</h2>
          <button type="button" onClick={onCancel}>
            {l("Cancelar")}
          </button>
        </div>
        <p className="skinPlacementHint">
          {l("Arrastra el accesorio para moverlo, tira de las esquinas para cambiar su tamaño y usa el asa circular para rotarlo.")}
        </p>
        <AccessoryPlacementEditor imageFront={imageFront} imageBack={imageBack} transform={draft} onChange={setDraft} />
        <div className="skinPlacementFooter">
          <span>
            {l("Tamaño")}: {Math.round(draft.scale * 100)}%
            {(draft.rotation || 0) !== 0 && ` · ${l("Rotacion")}: ${draft.rotation}°`}
          </span>
          <button type="button" onClick={() => setDraft({ offsetX: 0, offsetY: 0, scale: 1, rotation: 0 })}>
            {l("Restablecer")}
          </button>
          <button type="button" className="primary" onClick={() => onApply(draft)}>
            {l("Aplicar")}
          </button>
        </div>
      </div>
    </div>
  );
}

type AccessoryThumbProps = {
  imageFront: string | null;
  imageBack: string | null;
  className?: string;
};

// Miniatura recortada a la zona visible de las imagenes (las imagenes suelen ocupar todo el maniqui con mucho transparente).
export function AccessoryThumb({ imageFront, imageBack, className = "" }: AccessoryThumbProps) {
  const rect = useVisibleRect(imageFront, imageBack);
  const rectWidth = (rect.x1 - rect.x0) * MANNEQUIN_ASPECT;
  const rectHeight = rect.y1 - rect.y0;
  // Tamaño de la caja del maniqui en unidades del lado de la miniatura, con un pequeño margen.
  const unit = 0.9 / Math.max(rectWidth, rectHeight, 0.0001);
  const centerX = ((rect.x0 + rect.x1) / 2) * MANNEQUIN_ASPECT * unit;
  const centerY = ((rect.y0 + rect.y1) / 2) * unit;
  const boxStyle: CSSProperties = {
    width: `${MANNEQUIN_ASPECT * unit * 100}%`,
    height: `${unit * 100}%`,
    left: `${(0.5 - centerX) * 100}%`,
    top: `${(0.5 - centerY) * 100}%`,
  };

  return (
    <span className={`skinAccessoryThumbBox ${className}`}>
      {(imageFront || imageBack) && (
        <span className="skinAccessoryThumbInner" style={boxStyle}>
          {imageBack && <img className="skinCreatorLayer" src={imageBack} alt="" draggable={false} />}
          {imageFront && <img className="skinCreatorLayer" src={imageFront} alt="" draggable={false} />}
        </span>
      )}
    </span>
  );
}
