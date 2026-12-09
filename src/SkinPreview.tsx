import mannequinBackgroundImage from "./Images/SkinMannequin.png";
import mannequinCutoutImage from "./Images/SkinMannequinCutout.png";
import { getAccessoryTransformStyle } from "./SkinAccessoryPlacement";
import type { SavedSkinData, SavedSkinEntry, SkinAccessoryData, SkinAccessoryLook } from "./storage";

export type ResolvedSkinLook = {
  key: string;
  name: string;
  variantName: string | null;
  look: SkinAccessoryLook;
  // true si el objeto se borro y se dibuja con la copia guardada en la skin.
  isDetached: boolean;
};

// Traduce las entradas de una skin (accesorio + variante) a lo que hay que dibujar, en orden de capas.
// Los objetos borrados se dibujan con su copia; las entradas antiguas sin copia cuyo accesorio no existe se ignoran.
export function resolveSkinLooks(
  entries: Pick<SavedSkinEntry, "accessoryId" | "variantId" | "detached">[],
  accessories: SkinAccessoryData[],
): ResolvedSkinLook[] {
  return entries.flatMap(({ accessoryId, variantId, detached }): ResolvedSkinLook[] => {
    if (detached) {
      return [{ key: accessoryId, name: detached.accessoryName, variantName: detached.variantName, look: detached, isDetached: true }];
    }
    const accessory = accessories.find((current) => current.id === accessoryId);
    if (!accessory) return [];
    const variant = variantId ? accessory.variants.find((current) => current.id === variantId) ?? null : null;
    return [
      {
        key: `${accessoryId}-${variant?.id ?? "original"}`,
        name: accessory.name,
        variantName: variant?.name ?? null,
        look: variant ?? accessory,
        isDetached: false,
      },
    ];
  });
}

export function sumSkinStats(looks: ResolvedSkinLook[]) {
  const totals = {
    totalArmorBonus: 0,
    totalArmorPenalty: 0,
    totalSpeedBonus: 0,
    totalSpeedPenalty: 0,
    totalDamage: 0,
    totalRange: 0,
  };
  for (const { look } of looks) {
    totals.totalArmorBonus += look.armorBonus;
    totals.totalArmorPenalty += look.armorPenalty;
    totals.totalSpeedBonus += look.speedBonus;
    totals.totalSpeedPenalty += look.speedPenalty;
    totals.totalDamage += look.damage;
    totals.totalRange += look.isRanged ? look.range : 0;
  }
  return totals;
}

// Totales de una skin calculados con los accesorios actuales (los guardados en la skin pueden haberse quedado viejos).
export function getLiveSkinStats(skin: Pick<SavedSkinData, "entries">, accessories: SkinAccessoryData[]) {
  return sumSkinStats(resolveSkinLooks(skin.entries, accessories));
}

export function formatSkinStats(
  skin: Pick<SavedSkinData, "totalArmorBonus" | "totalArmorPenalty" | "totalSpeedBonus" | "totalSpeedPenalty" | "totalDamage" | "totalRange">,
  l: (value: string) => string,
) {
  const parts: string[] = [];
  if (skin.totalDamage) parts.push(`+${skin.totalDamage} ${l("daño")}`);
  if (skin.totalRange) parts.push(`+${skin.totalRange} ${l("alcance")}`);
  if (skin.totalArmorBonus) parts.push(`+${skin.totalArmorBonus} ${l("armadura")}`);
  if (skin.totalArmorPenalty) parts.push(`-${skin.totalArmorPenalty} ${l("armadura")}`);
  if (skin.totalSpeedBonus) parts.push(`+${skin.totalSpeedBonus} ${l("velocidad")}`);
  if (skin.totalSpeedPenalty) parts.push(`-${skin.totalSpeedPenalty} ${l("velocidad")}`);
  return parts.join(" · ") || l("Sin modificadores");
}

type SkinPreviewProps = {
  looks: ResolvedSkinLook[];
  className?: string;
  alt?: string;
};

// Capas de abajo a arriba: fondo, accesorios traseros, maniqui sin fondo, accesorios delanteros.
export function SkinPreview({ looks, className = "", alt = "" }: SkinPreviewProps) {
  return (
    <div className={`skinCreatorLayers ${className}`.trim()}>
      <img className="skinCreatorLayer" src={mannequinBackgroundImage} alt={alt} draggable={false} />
      {looks.map(
        ({ key, look }) =>
          look.imageBack && (
            <img
              key={`back-${key}`}
              className="skinCreatorLayer"
              style={getAccessoryTransformStyle(look)}
              src={look.imageBack}
              alt=""
              draggable={false}
            />
          ),
      )}
      <img className="skinCreatorLayer" src={mannequinCutoutImage} alt="" draggable={false} />
      {looks.map(
        ({ key, look }) =>
          look.imageFront && (
            <img
              key={`front-${key}`}
              className="skinCreatorLayer"
              style={getAccessoryTransformStyle(look)}
              src={look.imageFront}
              alt=""
              draggable={false}
            />
          ),
      )}
    </div>
  );
}
