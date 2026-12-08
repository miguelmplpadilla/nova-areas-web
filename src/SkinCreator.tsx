import { useEffect, useState } from "react";
import mannequinBackgroundImage from "./Images/SkinMannequin.png";
import mannequinCutoutImage from "./Images/SkinMannequinCutout.png";
import {
  AccessoryPlacementModal,
  AccessoryThumb,
  getAccessoryTransformStyle,
  type AccessoryTransform,
} from "./SkinAccessoryPlacement";
import { SkinAccessoryVariantPicker } from "./SkinAccessoryVariantPicker";
import {
  deleteSavedSkin,
  listSavedSkins,
  listSkinAccessories,
  saveSavedSkin,
  saveSkinAccessory,
  saveSkinAccessoryVariant,
  SkinAccessorySaveError,
  type SavedSkinData,
  type SkinAccessoryData,
  type SkinAccessoryLayer,
  type SkinAccessoryLook,
  type SkinAccessoryVariantData,
  type SkinBodyPart,
} from "./storage";

type SkinCreatorProps = {
  l: (value: string) => string;
  userId: string;
  savedSkins: SavedSkinData[];
  onSavedSkinsChange: (skins: SavedSkinData[]) => void;
  onBack: () => void;
};

type AccessoryForm = {
  name: string;
  imageFront: string | null;
  imageBack: string | null;
  armorBonus: string;
  armorPenalty: string;
  speedBonus: string;
  speedPenalty: string;
  offsetX: number;
  offsetY: number;
  scale: number;
  rotation: number;
};

const emptyAccessoryForm: AccessoryForm = {
  name: "",
  imageFront: null,
  imageBack: null,
  armorBonus: "0",
  armorPenalty: "0",
  speedBonus: "0",
  speedPenalty: "0",
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  rotation: 0,
};

function parseStat(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function lookToForm(look: SkinAccessoryLook): AccessoryForm {
  return {
    name: look.name,
    imageFront: look.imageFront,
    imageBack: look.imageBack,
    armorBonus: String(look.armorBonus),
    armorPenalty: String(look.armorPenalty),
    speedBonus: String(look.speedBonus),
    speedPenalty: String(look.speedPenalty),
    offsetX: look.offsetX,
    offsetY: look.offsetY,
    scale: look.scale,
    rotation: look.rotation,
  };
}

// `previous` es lo que se esta editando: si una imagen no ha cambiado se reutiliza el archivo ya subido.
function formToLook(form: AccessoryForm, previous: SkinAccessoryLook | null): SkinAccessoryLook {
  return {
    name: form.name.trim(),
    imageFront: form.imageFront,
    imageFrontPath: previous && form.imageFront === previous.imageFront ? previous.imageFrontPath : null,
    imageBack: form.imageBack,
    imageBackPath: previous && form.imageBack === previous.imageBack ? previous.imageBackPath : null,
    armorBonus: parseStat(form.armorBonus),
    armorPenalty: parseStat(form.armorPenalty),
    speedBonus: parseStat(form.speedBonus),
    speedPenalty: parseStat(form.speedPenalty),
    offsetX: form.offsetX,
    offsetY: form.offsetY,
    scale: form.scale,
    rotation: form.rotation,
  };
}

// Que se esta creando/editando en el modal del formulario.
type FormTarget =
  | { kind: "accessory"; accessory: SkinAccessoryData | null }
  | { kind: "variant"; accessory: SkinAccessoryData; variant: SkinAccessoryVariantData | null };

type EquippedAccessory = { accessoryId: string; variantId: string | null };

const SAVE_STAGE_LABELS: Record<SkinAccessorySaveError["stage"], string> = {
  config: "Configuracion de Firebase",
  compress: "Compresion de la imagen",
  upload: "Subida de la imagen a Firebase Storage",
  firestore: "Guardado de los datos en Firestore",
};

const LAYER_LABELS: Record<SkinAccessoryLayer, string> = {
  front: "Imagen delantera",
  back: "Imagen trasera",
};

const FIREBASE_ERROR_HINTS: Record<string, string> = {
  "storage/unauthorized": "No tienes permiso para subir a Storage. Revisa las reglas de Firebase Storage.",
  "storage/unauthenticated": "No has iniciado sesion o la sesion ha caducado.",
  "storage/bucket-not-found": "El bucket de Storage no existe. Revisa VITE_FIREBASE_STORAGE_BUCKET.",
  "storage/project-not-found": "El proyecto de Firebase no existe o no tiene Storage activado.",
  "storage/quota-exceeded": "Se ha superado la cuota de Firebase Storage.",
  "storage/retry-limit-exceeded": "La subida tardo demasiado. Revisa tu conexion.",
  "storage/canceled": "La subida fue cancelada.",
  "storage/unknown":
    "Error desconocido de Storage. Suele indicar que Storage no esta activado en el proyecto o un problema de CORS.",
  "permission-denied": "No tienes permiso para escribir en Firestore. Revisa las reglas de Firestore.",
  unauthenticated: "No has iniciado sesion o la sesion ha caducado.",
  unavailable: "Firestore no esta disponible. Revisa tu conexion.",
  "resource-exhausted": "Se ha superado la cuota de Firestore.",
  "invalid-argument": "Firestore rechazo los datos enviados.",
  "not-found": "La base de datos de Firestore no existe en el proyecto.",
};

function describeSaveError(error: unknown, l: (value: string) => string): string[] {
  if (error instanceof SkinAccessorySaveError) {
    const layerLabel = error.layer ? ` (${l(LAYER_LABELS[error.layer])})` : "";
    const lines = [`${l("Paso que fallo")}: ${l(SAVE_STAGE_LABELS[error.stage])}${layerLabel}`];
    const hint = error.code ? FIREBASE_ERROR_HINTS[error.code] : null;
    if (hint) lines.push(l(hint));
    if (error.code) lines.push(`${l("Codigo")}: ${error.code}`);
    if (error.message) lines.push(`${l("Detalle")}: ${error.message}`);
    return lines;
  }

  return [`${l("Detalle")}: ${error instanceof Error ? error.message : String(error)}`];
}

function formatSkinStats(skin: SavedSkinData, l: (value: string) => string) {
  const parts: string[] = [];
  if (skin.totalArmorBonus) parts.push(`+${skin.totalArmorBonus} ${l("armadura")}`);
  if (skin.totalArmorPenalty) parts.push(`-${skin.totalArmorPenalty} ${l("armadura")}`);
  if (skin.totalSpeedBonus) parts.push(`+${skin.totalSpeedBonus} ${l("velocidad")}`);
  if (skin.totalSpeedPenalty) parts.push(`-${skin.totalSpeedPenalty} ${l("velocidad")}`);
  return parts.join(" · ") || l("Sin modificadores");
}

function formatAccessoryStats(accessory: SkinAccessoryLook, l: (value: string) => string) {
  const parts: string[] = [];
  if (accessory.armorBonus) parts.push(`+${accessory.armorBonus} ${l("armadura")}`);
  if (accessory.armorPenalty) parts.push(`-${accessory.armorPenalty} ${l("armadura")}`);
  if (accessory.speedBonus) parts.push(`+${accessory.speedBonus} ${l("velocidad")}`);
  if (accessory.speedPenalty) parts.push(`-${accessory.speedPenalty} ${l("velocidad")}`);
  return parts.join(" · ");
}

// Iconos PNG de game-icons.net (CC BY 3.0). Ver src/Images/skins/icons/CREDITS.md
const skinIcons = import.meta.glob<string>("./Images/skins/icons/*.png", {
  eager: true,
  import: "default",
});

function skinIcon(name: string) {
  return skinIcons[`./Images/skins/icons/${name}.png`];
}

// Ordenadas de arriba a abajo segun su posicion en el cuerpo.
const SKIN_BODY_PARTS: { id: SkinBodyPart; label: string; icon: string }[] = [
  { id: "head", label: "Cabeza", icon: "part-head" },
  { id: "neck", label: "Cuello", icon: "part-neck" },
  { id: "torso", label: "Torso", icon: "part-torso" },
  { id: "arms", label: "Brazos", icon: "part-arms" },
  { id: "legs", label: "Piernas", icon: "part-legs" },
  { id: "feet", label: "Pies", icon: "part-feet" },
];

export function SkinCreator({ l, userId, savedSkins, onSavedSkinsChange, onBack }: SkinCreatorProps) {
  const [selectedPart, setSelectedPart] = useState<SkinBodyPart | null>(null);
  const [accessories, setAccessories] = useState<SkinAccessoryData[]>([]);
  const [isAccessoryModalOpen, setIsAccessoryModalOpen] = useState(false);
  const [isSaveSkinModalOpen, setIsSaveSkinModalOpen] = useState(false);
  const [skinNameDraft, setSkinNameDraft] = useState("");
  const [editingSkinId, setEditingSkinId] = useState<string | null>(null);
  const [isSavingSkin, setIsSavingSkin] = useState(false);
  const [skinSaveError, setSkinSaveError] = useState<string | null>(null);
  const [accessoryForm, setAccessoryForm] = useState<AccessoryForm>(emptyAccessoryForm);
  const [isSavingAccessory, setIsSavingAccessory] = useState(false);
  const [accessoryError, setAccessoryError] = useState<string[] | null>(null);
  const [equipped, setEquipped] = useState<EquippedAccessory[]>([]);
  const [formTarget, setFormTarget] = useState<FormTarget>({ kind: "accessory", accessory: null });
  const [isPlacementModalOpen, setIsPlacementModalOpen] = useState(false);
  const [variantPicker, setVariantPicker] = useState<{ accessoryId: string; anchorRect: DOMRect } | null>(null);
  // Lo que se dibuja en el maniqui: el original o la variante elegida de cada accesorio puesto.
  const equippedLooks = equipped.flatMap(({ accessoryId, variantId }) => {
    const accessory = accessories.find((current) => current.id === accessoryId);
    if (!accessory) return [];
    const variant = variantId ? accessory.variants.find((current) => current.id === variantId) : null;
    return [{ key: `${accessoryId}-${variantId ?? "original"}`, look: variant ?? accessory }];
  });
  const pickerAccessory = variantPicker
    ? accessories.find((accessory) => accessory.id === variantPicker.accessoryId) ?? null
    : null;
  const isEditing = formTarget.kind === "accessory" ? Boolean(formTarget.accessory) : Boolean(formTarget.variant);
  const selectedPartInfo = SKIN_BODY_PARTS.find((part) => part.id === selectedPart) ?? null;
  const selectedPartAccessories = accessories.filter((accessory) => accessory.bodyPart === selectedPart);

  useEffect(() => {
    let isCancelled = false;
    listSkinAccessories(userId)
      .then((loaded) => {
        if (!isCancelled) setAccessories(loaded);
      })
      .catch((error) => console.error("No se pudieron cargar los accesorios", error));
    return () => {
      isCancelled = true;
    };
  }, [userId]);

  function openFormModal(target: FormTarget, form: AccessoryForm) {
    setVariantPicker(null);
    setFormTarget(target);
    setAccessoryForm(form);
    setAccessoryError(null);
    setIsAccessoryModalOpen(true);
  }

  function openAccessoryModal() {
    openFormModal({ kind: "accessory", accessory: null }, emptyAccessoryForm);
  }

  function openEditAccessoryModal(accessory: SkinAccessoryData) {
    openFormModal({ kind: "accessory", accessory }, lookToForm(accessory));
  }

  function openAddVariantModal(accessory: SkinAccessoryData) {
    // Se parte de la posicion, tamaño y rotacion del original, que suele ser donde tambien va la variante.
    openFormModal(
      { kind: "variant", accessory, variant: null },
      { ...emptyAccessoryForm, offsetX: accessory.offsetX, offsetY: accessory.offsetY, scale: accessory.scale, rotation: accessory.rotation },
    );
  }

  function openEditVariantModal(accessory: SkinAccessoryData, variant: SkinAccessoryVariantData) {
    openFormModal({ kind: "variant", accessory, variant }, lookToForm(variant));
  }

  function toggleVariantPicker(accessoryId: string, anchor: HTMLElement) {
    setVariantPicker((previous) =>
      previous?.accessoryId === accessoryId ? null : { accessoryId, anchorRect: anchor.getBoundingClientRect() },
    );
  }

  function closeAccessoryModal() {
    if (isSavingAccessory) return;
    setIsPlacementModalOpen(false);
    setIsAccessoryModalOpen(false);
  }

  function applyAccessoryPlacement(transform: AccessoryTransform) {
    setAccessoryForm((previous) => ({
      ...previous,
      offsetX: transform.offsetX,
      offsetY: transform.offsetY,
      scale: transform.scale,
      rotation: transform.rotation,
    }));
    setIsPlacementModalOpen(false);
  }

  function updateAccessoryImage(layer: SkinAccessoryLayer, file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        const image = reader.result;
        setAccessoryForm((previous) =>
          layer === "front" ? { ...previous, imageFront: image } : { ...previous, imageBack: image },
        );
      }
    };
    reader.readAsDataURL(file);
  }

  // Pulsar la version que ya esta puesta la quita; pulsar otra la cambia manteniendo su orden de capas.
  function selectAccessoryVariant(accessoryId: string, variantId: string | null) {
    setEquipped((previous) => {
      const current = previous.find((item) => item.accessoryId === accessoryId);
      if (!current) return [...previous, { accessoryId, variantId }];
      if (current.variantId === variantId) return previous.filter((item) => item.accessoryId !== accessoryId);
      return previous.map((item) => (item.accessoryId === accessoryId ? { accessoryId, variantId } : item));
    });
  }

  function moveEquipped(index: number, direction: -1 | 1) {
    setEquipped((previous) => {
      const target = index + direction;
      if (target < 0 || target >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function computeSkinStats() {
    let totalArmorBonus = 0;
    let totalArmorPenalty = 0;
    let totalSpeedBonus = 0;
    let totalSpeedPenalty = 0;
    for (const { accessoryId, variantId } of equipped) {
      const accessory = accessories.find((a) => a.id === accessoryId);
      if (!accessory) continue;
      const variant = variantId ? accessory.variants.find((v) => v.id === variantId) : null;
      const look = variant ?? accessory;
      totalArmorBonus += look.armorBonus;
      totalArmorPenalty += look.armorPenalty;
      totalSpeedBonus += look.speedBonus;
      totalSpeedPenalty += look.speedPenalty;
    }
    return { totalArmorBonus, totalArmorPenalty, totalSpeedBonus, totalSpeedPenalty };
  }

  function openSaveSkinModal(existingSkinId?: string) {
    const existingSkin = existingSkinId ? savedSkins.find((s) => s.id === existingSkinId) : null;
    setSkinNameDraft(existingSkin?.name ?? "");
    setEditingSkinId(existingSkinId ?? null);
    setSkinSaveError(null);
    setIsSaveSkinModalOpen(true);
  }

  async function submitSaveSkin() {
    const name = skinNameDraft.trim();
    if (!name) {
      setSkinSaveError(l("La skin necesita un nombre."));
      return;
    }
    if (equipped.length === 0) {
      setSkinSaveError(l("Equipa al menos un accesorio."));
      return;
    }
    setIsSavingSkin(true);
    setSkinSaveError(null);
    try {
      const stats = computeSkinStats();
      const saved = await saveSavedSkin(userId, {
        id: editingSkinId ?? "",
        name,
        entries: equipped.map(({ accessoryId, variantId }) => ({ accessoryId, variantId })),
        ...stats,
      });
      onSavedSkinsChange(
        editingSkinId
          ? savedSkins.map((s) => (s.id === saved.id ? saved : s))
          : [...savedSkins, saved],
      );
      setIsSaveSkinModalOpen(false);
    } catch (error) {
      console.error("No se pudo guardar la skin", error);
      setSkinSaveError(`${l("No se pudo guardar la skin.")}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setIsSavingSkin(false);
    }
  }

  function loadSkin(skin: SavedSkinData) {
    setEquipped(skin.entries.map(({ accessoryId, variantId }) => ({ accessoryId, variantId })));
  }

  async function handleDeleteSkin(skinId: string) {
    try {
      await deleteSavedSkin(userId, skinId);
      onSavedSkinsChange(savedSkins.filter((s) => s.id !== skinId));
    } catch (error) {
      console.error("No se pudo eliminar la skin", error);
    }
  }

  async function submitAccessory() {
    if (!selectedPart || isSavingAccessory) return;
    if (!accessoryForm.name.trim()) {
      setAccessoryError([l(formTarget.kind === "variant" ? "La variante necesita un nombre." : "El accesorio necesita un nombre.")]);
      return;
    }
    if (!accessoryForm.imageFront && !accessoryForm.imageBack) {
      setAccessoryError([l("Necesita al menos una imagen (delantera o trasera).")]);
      return;
    }

    setIsSavingAccessory(true);
    setAccessoryError(null);
    try {
      let saved: SkinAccessoryData;
      if (formTarget.kind === "variant") {
        // Se usa la version mas reciente del accesorio por si sus variantes han cambiado mientras el modal estaba abierto.
        const accessory = accessories.find((current) => current.id === formTarget.accessory.id) ?? formTarget.accessory;
        saved = await saveSkinAccessoryVariant(userId, accessory, {
          ...formToLook(accessoryForm, formTarget.variant),
          id: formTarget.variant?.id ?? "",
        });
      } else {
        const previous = formTarget.accessory;
        saved = await saveSkinAccessory(
          userId,
          {
            ...formToLook(accessoryForm, previous),
            id: previous?.id ?? "",
            bodyPart: previous?.bodyPart ?? selectedPart,
            variants: previous?.variants ?? [],
          },
          previous,
        );
      }
      setAccessories((previous) =>
        previous.some((accessory) => accessory.id === saved.id)
          ? previous.map((accessory) => (accessory.id === saved.id ? saved : accessory))
          : [...previous, saved],
      );
      setIsAccessoryModalOpen(false);
    } catch (error) {
      console.error("No se pudo guardar", error);
      setAccessoryError([
        l(formTarget.kind === "variant" ? "No se pudo guardar la variante." : "No se pudo guardar el accesorio."),
        ...describeSaveError(error, l),
      ]);
    } finally {
      setIsSavingAccessory(false);
    }
  }

  return (
    <main className="skinCreatorShell">
      <aside className="skinCreatorPanel">
        <header className="skinCreatorHeader">
          <h2>{l("Creador de skins")}</h2>
          <button onClick={onBack}>{l("Volver al menu de inicio")}</button>
        </header>

        <nav className="skinCreatorParts">
          {SKIN_BODY_PARTS.map((part) => (
            <button
              key={part.id}
              className={selectedPart === part.id ? "selected" : ""}
              onClick={() => setSelectedPart(part.id)}
            >
              <img className="skinCreatorIcon" src={skinIcon(part.icon)} alt="" draggable={false} />
              <span>{l(part.label)}</span>
            </button>
          ))}
        </nav>

        <div className="skinSavedSection">
          <div className="skinSavedHeader">
            <h3>{l("Skins guardadas")}</h3>
            <button
              className="primary"
              disabled={equipped.length === 0}
              onClick={() => openSaveSkinModal()}
              title={equipped.length === 0 ? l("Equipa al menos un accesorio.") : undefined}
            >
              + {l("Guardar skin")}
            </button>
          </div>
          {savedSkins.length === 0 ? (
            <p className="emptyText">{l("No hay skins guardadas.")}</p>
          ) : (
            <div className="skinSavedList">
              {savedSkins.map((skin) => (
                <div className="skinSavedItem" key={skin.id}>
                  <button className="skinSavedItemMain" onClick={() => loadSkin(skin)}>
                    <strong>{skin.name}</strong>
                    <small>{formatSkinStats(skin, l)}</small>
                    <small>{skin.entries.length} {l(skin.entries.length === 1 ? "accesorio" : "accesorios")}</small>
                  </button>
                  <div className="skinSavedItemActions">
                    <button onClick={() => openSaveSkinModal(skin.id)} title={l("Sobrescribir")}>
                      {l("Sobrescribir")}
                    </button>
                    <button onClick={() => void handleDeleteSkin(skin.id)} title={l("Eliminar")}>
                      {l("Eliminar")}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      <section className="skinCreatorStage">
        {/* Capas de abajo a arriba: fondo, accesorios traseros, maniqui sin fondo, accesorios delanteros */}
        <div className="skinCreatorLayers">
          <img className="skinCreatorLayer" src={mannequinBackgroundImage} alt={l("Maniqui base")} draggable={false} />
          {equippedLooks.map(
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
          {equippedLooks.map(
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
        {equipped.length >= 2 && (
          <div className="skinLayerOrder">
            <small className="skinLayerOrderLabel">{l("Orden de capas")}</small>
            <div className="skinLayerOrderList">
              {[...equipped].reverse().map(({ accessoryId, variantId }) => {
                const accessory = accessories.find((a) => a.id === accessoryId);
                if (!accessory) return null;
                const variant = variantId ? accessory.variants.find((v) => v.id === variantId) : null;
                const look = variant ?? accessory;
                const realIndex = equipped.findIndex((e) => e.accessoryId === accessoryId);
                const isFirst = realIndex === equipped.length - 1;
                const isLast = realIndex === 0;
                return (
                  <div className="skinLayerOrderItem" key={accessoryId}>
                    <button
                      className="skinLayerOrderArrow"
                      disabled={isFirst}
                      onClick={() => moveEquipped(realIndex, 1)}
                    >
                      &lsaquo;
                    </button>
                    <div className="skinLayerOrderContent">
                      <AccessoryThumb className="skinLayerOrderThumb" imageFront={look.imageFront} imageBack={look.imageBack} />
                      <small>{accessory.name}</small>
                    </div>
                    <button
                      className="skinLayerOrderArrow"
                      disabled={isLast}
                      onClick={() => moveEquipped(realIndex, -1)}
                    >
                      &rsaquo;
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <aside className="skinCreatorPanel">
        {selectedPartInfo ? (
          <>
            <header className="skinCreatorHeader skinCreatorPartHeader">
              <h2>{l(selectedPartInfo.label)}</h2>
              <button className="primary" onClick={openAccessoryModal} title={l("Añadir accesorio")}>
                + {l("Añadir accesorio")}
              </button>
            </header>
            <div className="skinCreatorOptions">
              {selectedPartAccessories.length === 0 && (
                <p className="emptyText">{l("Todavia no hay accesorios. Pulsa \"Añadir accesorio\" para crear uno.")}</p>
              )}
              {selectedPartAccessories.map((accessory) => {
                const equippedItem = equipped.find((item) => item.accessoryId === accessory.id);
                const equippedVariant = equippedItem?.variantId
                  ? accessory.variants.find((variant) => variant.id === equippedItem.variantId)
                  : null;
                const isPickerOpen = variantPicker?.accessoryId === accessory.id;
                return (
                  <div className="skinAccessoryRow" key={accessory.id}>
                    <button
                      className={`skinAccessoryItem${equippedItem ? " selected" : ""}${isPickerOpen ? " pickerOpen" : ""}`}
                      data-variant-anchor={accessory.id}
                      aria-expanded={isPickerOpen}
                      onClick={(event) => toggleVariantPicker(accessory.id, event.currentTarget)}
                      title={l("Elegir variante")}
                    >
                      <AccessoryThumb
                        className="skinAccessoryThumb"
                        imageFront={(equippedVariant ?? accessory).imageFront}
                        imageBack={(equippedVariant ?? accessory).imageBack}
                      />
                      <div className="skinAccessoryInfo">
                        <strong>{accessory.name}</strong>
                        <small>
                          {equippedItem
                            ? `${l("Puesto")}: ${equippedVariant?.name ?? l("Original")}`
                            : formatAccessoryStats(accessory, l) || l("Sin modificadores")}
                        </small>
                        {accessory.variants.length > 0 && (
                          <small>
                            {accessory.variants.length} {l(accessory.variants.length === 1 ? "variante" : "variantes")}
                          </small>
                        )}
                      </div>
                    </button>
                    <button
                      className="skinAccessoryEdit"
                      onClick={() => openEditAccessoryModal(accessory)}
                      title={l("Editar accesorio")}
                    >
                      {l("Editar")}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <p className="emptyText">{l("Selecciona una parte del cuerpo.")}</p>
        )}
      </aside>

      {isAccessoryModalOpen && selectedPartInfo && (
        <div className="modalBackdrop" onMouseDown={closeAccessoryModal}>
          <div className="modalPanel skinAccessoryModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>
                {formTarget.kind === "variant"
                  ? `${isEditing ? l("Editar variante") : l("Nueva variante")} · ${formTarget.accessory.name}`
                  : `${isEditing ? l("Editar accesorio") : l("Nuevo accesorio")} · ${l(selectedPartInfo.label)}`}
              </h2>
              <button disabled={isSavingAccessory} onClick={closeAccessoryModal}>
                {l("Cerrar")}
              </button>
            </div>
            <label>
              {l("Nombre")}
              <input
                autoFocus
                value={accessoryForm.name}
                onChange={(event) => setAccessoryForm((previous) => ({ ...previous, name: event.target.value }))}
              />
            </label>
            <div className="skinAccessoryImages">
              {(["front", "back"] as const).map((layer) => {
                const image = layer === "front" ? accessoryForm.imageFront : accessoryForm.imageBack;
                return (
                  <div className="skinAccessoryImageField" key={layer}>
                    <label className="fileControl">
                      {l(LAYER_LABELS[layer])}
                      <small>{layer === "front" ? l("Se dibuja delante del maniqui") : l("Se dibuja detras del maniqui")}</small>
                      <input
                        accept="image/png,image/webp,image/jpeg"
                        type="file"
                        onChange={(event) => updateAccessoryImage(layer, event.target.files?.[0])}
                      />
                    </label>
                    <div className="skinAccessoryPreview">
                      {image ? (
                        <>
                          <img src={image} alt="" draggable={false} />
                          <button
                            type="button"
                            onClick={() =>
                              setAccessoryForm((previous) =>
                                layer === "front" ? { ...previous, imageFront: null } : { ...previous, imageBack: null },
                              )
                            }
                          >
                            {l("Quitar")}
                          </button>
                        </>
                      ) : (
                        <span>{l("Sin imagen")}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="skinAccessoryPlacementSummary">
              <div>
                <strong>{l("Posicion y tamaño")}</strong>
                <small>
                  {l("Tamaño")}: {Math.round(accessoryForm.scale * 100)}% ·{" "}
                  {accessoryForm.offsetX === 0 && accessoryForm.offsetY === 0 ? l("Centrado") : l("Desplazado")}
                  {(accessoryForm.rotation || 0) !== 0 && ` · ${l("Rotacion")}: ${accessoryForm.rotation}°`}
                </small>
              </div>
              <button
                type="button"
                disabled={!accessoryForm.imageFront && !accessoryForm.imageBack}
                title={!accessoryForm.imageFront && !accessoryForm.imageBack ? l("Sube primero una imagen.") : undefined}
                onClick={() => setIsPlacementModalOpen(true)}
              >
                {l("Ajustar en el maniqui")}
              </button>
            </div>
            {formTarget.kind === "variant" && (
              <p className="skinVariantStatsHint">
                {l("Estos valores se suman o restan a los del original")} ({formatAccessoryStats(formTarget.accessory, l) || l("Sin modificadores")}).
              </p>
            )}
            <div className="skinAccessoryStats">
              <label>
                {l("Armadura que da")}
                <input
                  min={0}
                  type="number"
                  value={accessoryForm.armorBonus}
                  onChange={(event) => setAccessoryForm((previous) => ({ ...previous, armorBonus: event.target.value }))}
                />
              </label>
              <label>
                {l("Armadura que quita")}
                <input
                  min={0}
                  type="number"
                  value={accessoryForm.armorPenalty}
                  onChange={(event) => setAccessoryForm((previous) => ({ ...previous, armorPenalty: event.target.value }))}
                />
              </label>
              <label>
                {l("Velocidad que da")}
                <input
                  min={0}
                  type="number"
                  value={accessoryForm.speedBonus}
                  onChange={(event) => setAccessoryForm((previous) => ({ ...previous, speedBonus: event.target.value }))}
                />
              </label>
              <label>
                {l("Velocidad que quita")}
                <input
                  min={0}
                  type="number"
                  value={accessoryForm.speedPenalty}
                  onChange={(event) => setAccessoryForm((previous) => ({ ...previous, speedPenalty: event.target.value }))}
                />
              </label>
            </div>
            {accessoryError && (
              <div className="skinAccessoryError">
                {accessoryError.map((line, index) => (
                  <p key={index}>{line}</p>
                ))}
              </div>
            )}
            <button className="primary" disabled={isSavingAccessory} onClick={() => void submitAccessory()}>
              {isSavingAccessory ? l("Guardando...")
                : isEditing
                  ? l("Guardar cambios")
                  : formTarget.kind === "variant"
                    ? l("Guardar variante")
                    : l("Guardar accesorio")}
            </button>
          </div>
        </div>
      )}

      {variantPicker && pickerAccessory && (
        <SkinAccessoryVariantPicker
          l={l}
          accessory={pickerAccessory}
          anchorRect={variantPicker.anchorRect}
          selectedVariantId={equipped.find((item) => item.accessoryId === pickerAccessory.id)?.variantId}
          onSelect={(variantId) => selectAccessoryVariant(pickerAccessory.id, variantId)}
          onAddVariant={() => openAddVariantModal(pickerAccessory)}
          onEditVariant={(variant) => openEditVariantModal(pickerAccessory, variant)}
          onClose={() => setVariantPicker(null)}
        />
      )}

      {isAccessoryModalOpen && isPlacementModalOpen && (
        <AccessoryPlacementModal
          l={l}
          imageFront={accessoryForm.imageFront}
          imageBack={accessoryForm.imageBack}
          initialTransform={{
            offsetX: accessoryForm.offsetX,
            offsetY: accessoryForm.offsetY,
            scale: accessoryForm.scale,
            rotation: accessoryForm.rotation,
          }}
          onApply={applyAccessoryPlacement}
          onCancel={() => setIsPlacementModalOpen(false)}
        />
      )}

      {isSaveSkinModalOpen && (
        <div className="modalBackdrop" onMouseDown={() => !isSavingSkin && setIsSaveSkinModalOpen(false)}>
          <div className="modalPanel skinSaveModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{editingSkinId ? l("Sobrescribir skin") : l("Guardar skin")}</h2>
              <button disabled={isSavingSkin} onClick={() => setIsSaveSkinModalOpen(false)}>
                {l("Cerrar")}
              </button>
            </div>
            <label>
              {l("Nombre")}
              <input
                autoFocus
                value={skinNameDraft}
                onChange={(event) => setSkinNameDraft(event.target.value)}
              />
            </label>
            <p className="skinSaveModalInfo">
              {equipped.length} {l(equipped.length === 1 ? "accesorio" : "accesorios")} · {formatSkinStats({ totalArmorBonus: 0, totalArmorPenalty: 0, totalSpeedBonus: 0, totalSpeedPenalty: 0, ...computeSkinStats(), id: "", name: "", entries: [] }, l)}
            </p>
            {skinSaveError && <p className="skinAccessoryError">{skinSaveError}</p>}
            <button className="primary" disabled={isSavingSkin} onClick={() => void submitSaveSkin()}>
              {isSavingSkin ? l("Guardando...") : editingSkinId ? l("Sobrescribir") : l("Guardar skin")}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
