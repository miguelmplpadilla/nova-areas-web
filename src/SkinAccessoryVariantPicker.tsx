import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessoryThumb } from "./SkinAccessoryPlacement";
import type { SkinAccessoryData, SkinAccessoryLook, SkinAccessoryVariantData } from "./storage";

type VariantPickerProps = {
  l: (value: string) => string;
  accessory: SkinAccessoryData;
  anchorRect: DOMRect;
  // undefined: el accesorio no esta puesto. null: puesto el original. string: puesta esa variante.
  selectedVariantId: string | null | undefined;
  onSelect: (variantId: string | null) => void;
  onAddVariant: () => void;
  onEditVariant: (variant: SkinAccessoryVariantData) => void;
  onClose: () => void;
};

type HoveredTile = { title: string; lines: string[]; rect: DOMRect };

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 8;

function formatChanges(look: SkinAccessoryLook, l: (value: string) => string) {
  const added: string[] = [];
  const removed: string[] = [];
  if (look.damage) added.push(`+${look.damage} ${l("daño")}`);
  if (look.isRanged && look.range) added.push(`+${look.range} ${l("alcance")}`);
  if (look.armorBonus) added.push(`+${look.armorBonus} ${l("armadura")}`);
  if (look.speedBonus) added.push(`+${look.speedBonus} ${l("velocidad")}`);
  if (look.armorPenalty) removed.push(`-${look.armorPenalty} ${l("armadura")}`);
  if (look.speedPenalty) removed.push(`-${look.speedPenalty} ${l("velocidad")}`);
  if (added.length === 0 && removed.length === 0) return [l("Sin modificadores")];

  return [
    `${l("Suma")}: ${added.length > 0 ? added.join(", ") : "—"}`,
    `${l("Resta")}: ${removed.length > 0 ? removed.join(", ") : "—"}`,
  ];
}

// Modal pequeño anclado encima del accesorio pulsado, con las variantes en una lista horizontal.
export function SkinAccessoryVariantPicker({
  l,
  accessory,
  anchorRect,
  selectedVariantId,
  onSelect,
  onAddVariant,
  onEditVariant,
  onClose,
}: VariantPickerProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const [hovered, setHovered] = useState<HoveredTile | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Encima del accesorio; si no cabe arriba, debajo. Alineado a su borde derecho y dentro de la ventana.
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;
    const width = Math.min(Math.max(anchorRect.width, 300), window.innerWidth - VIEWPORT_MARGIN * 2);
    const height = popover.offsetHeight;
    const above = anchorRect.top - ANCHOR_GAP - height;
    const top = above >= VIEWPORT_MARGIN ? above : anchorRect.bottom + ANCHOR_GAP;
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, anchorRect.right - width),
      window.innerWidth - width - VIEWPORT_MARGIN,
    );
    setPosition({ top, left, width });
  }, [anchorRect, accessory.variants.length]);

  useEffect(() => {
    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      (popoverRef.current?.contains(target) ||
        // El propio accesorio se encarga de abrir/cerrar al pulsarlo.
        (target instanceof Element && target.closest("[data-variant-anchor]")));
    const handleMouseDown = (event: MouseEvent) => {
      if (!isInside(event.target)) onCloseRef.current();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    const handleScroll = (event: Event) => {
      if (!isInside(event.target)) onCloseRef.current();
    };
    const handleResize = () => onCloseRef.current();
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  const tiles: { id: string | null; title: string; look: SkinAccessoryLook; variant: SkinAccessoryVariantData | null }[] = [
    { id: null, title: l("Original"), look: accessory, variant: null },
    ...accessory.variants.map((variant) => ({ id: variant.id, title: variant.name, look: variant, variant })),
  ];

  return (
    <>
      <div
        ref={popoverRef}
        className="skinVariantPicker"
        role="dialog"
        aria-label={accessory.name}
        style={
          position
            ? { top: position.top, left: position.left, width: position.width }
            : { visibility: "hidden", top: 0, left: 0 }
        }
      >
        <div className="skinVariantPickerHeader">
          <strong>{accessory.name}</strong>
          <button type="button" className="skinVariantPickerClose" onClick={onClose} aria-label={l("Cerrar")}>
            ×
          </button>
        </div>
        <div className="skinVariantList" onScroll={() => setHovered(null)}>
          {tiles.map((tile) => {
            const isSelected = selectedVariantId !== undefined && selectedVariantId === tile.id;
            const tooltip = {
              title: tile.variant ? `${tile.title} · ${l("respecto al original")}` : tile.title,
              lines: formatChanges(tile.look, l),
            };
            return (
              <div className="skinVariantTileWrapper" key={tile.id ?? "original"}>
                <button
                  type="button"
                  className={`skinVariantTile${isSelected ? " selected" : ""}`}
                  onClick={() => onSelect(tile.id)}
                  onMouseEnter={(event) => setHovered({ ...tooltip, rect: event.currentTarget.getBoundingClientRect() })}
                  onMouseLeave={() => setHovered(null)}
                  aria-pressed={isSelected}
                  aria-label={`${tile.title}. ${tooltip.lines.join(". ")}`}
                >
                  <AccessoryThumb className="skinVariantTileThumb" imageFront={tile.look.imageFront} imageBack={tile.look.imageBack} />
                  <span className="skinVariantTileName">{tile.title}</span>
                </button>
                {tile.variant && (
                  <button
                    type="button"
                    className="skinVariantTileEdit"
                    title={l("Editar variante")}
                    aria-label={l("Editar variante")}
                    onClick={() => onEditVariant(tile.variant!)}
                  >
                    ✎
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            className="skinVariantTile skinVariantAdd"
            onClick={onAddVariant}
            title={l("Añadir variante")}
            aria-label={l("Añadir variante")}
          >
            +
          </button>
        </div>
      </div>
      {hovered && (
        <div
          className="skinVariantTooltip"
          style={{ left: hovered.rect.left + hovered.rect.width / 2, top: hovered.rect.top - 6 }}
        >
          <strong>{hovered.title}</strong>
          {hovered.lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      )}
    </>
  );
}
