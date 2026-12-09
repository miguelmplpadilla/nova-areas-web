import { useState, type Dispatch, type SetStateAction } from "react";
import { AccessoryPlacementModal, AccessoryThumb, type AccessoryTransform } from "./SkinAccessoryPlacement";
import { formatSkinStats, getLiveSkinStats, resolveSkinLooks, SkinPreview, sumSkinStats } from "./SkinPreview";
import { SkinAccessoryVariantPicker } from "./SkinAccessoryVariantPicker";
import {
  deleteSavedSkin,
  deleteSkinAccessory,
  deleteSkinAccessoryVariant,
  deleteUnusedSavedSkinImages,
  getSavedSkinsImagePaths,
  saveSavedSkin,
  saveSkinAccessory,
  saveSkinAccessoryVariant,
  SkinAccessorySaveError,
  type SavedSkinData,
  type SavedSkinEntry,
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
  accessories: SkinAccessoryData[];
  onAccessoriesChange: Dispatch<SetStateAction<SkinAccessoryData[]>>;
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
  damage: string;
  isRanged: boolean;
  range: string;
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
  damage: "0",
  isRanged: false,
  range: "0",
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
    damage: String(look.damage),
    isRanged: look.isRanged,
    range: String(look.range),
    offsetX: look.offsetX,
    offsetY: look.offsetY,
    scale: look.scale,
    rotation: look.rotation,
  };
}

// `previous` es lo que se esta editando: si una imagen no ha cambiado se reutiliza el archivo ya subido.
// Las armas no tienen armadura y el resto de partes no tienen daño: lo que no aplica se guarda a 0.
function formToLook(form: AccessoryForm, previous: SkinAccessoryLook | null, isWeapon: boolean): SkinAccessoryLook {
  return {
    name: form.name.trim(),
    imageFront: form.imageFront,
    imageFrontPath: previous && form.imageFront === previous.imageFront ? previous.imageFrontPath : null,
    imageBack: form.imageBack,
    imageBackPath: previous && form.imageBack === previous.imageBack ? previous.imageBackPath : null,
    armorBonus: isWeapon ? 0 : parseStat(form.armorBonus),
    armorPenalty: isWeapon ? 0 : parseStat(form.armorPenalty),
    speedBonus: parseStat(form.speedBonus),
    speedPenalty: parseStat(form.speedPenalty),
    damage: isWeapon ? parseStat(form.damage) : 0,
    isRanged: isWeapon && form.isRanged,
    range: isWeapon && form.isRanged ? parseStat(form.range) : 0,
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

// Lo mismo que una entrada de skin: puede ser una copia de un objeto borrado si viene de una skin cargada.
type EquippedAccessory = SavedSkinEntry;

/**
 * Al borrar un objeto, las entradas de skin que lo llevan puesto pasan a guardar una copia suya (con un id propio)
 * para que la skin lo siga mostrando. Si se borra un original con variantes, las entradas de la variante ascendida
 * pasan a apuntar al original. Devuelve null si no hay cambios.
 */
function detachDeletedEntries(
  entries: SavedSkinEntry[],
  accessory: SkinAccessoryData,
  deletedVariantId: string | null,
): SavedSkinEntry[] | null {
  const deletedVariant = deletedVariantId ? accessory.variants.find((variant) => variant.id === deletedVariantId) ?? null : null;
  const promotedId = deletedVariantId ? null : accessory.variants[0]?.id ?? null;
  const isDeletedEntry = (entry: SavedSkinEntry) => {
    if (entry.detached || entry.accessoryId !== accessory.id) return false;
    if (deletedVariantId) return entry.variantId === deletedVariantId;
    // Original: tambien las entradas cuya variante ya no existia, porque se dibujaban con el original.
    return !entry.variantId || !accessory.variants.some((variant) => variant.id === entry.variantId);
  };

  let changed = false;
  const next = entries.map((entry): SavedSkinEntry => {
    if (isDeletedEntry(entry)) {
      changed = true;
      const look = deletedVariant ?? accessory;
      return {
        accessoryId: `detached-${crypto.randomUUID()}`,
        variantId: null,
        detached: {
          name: look.name,
          imageFront: look.imageFront,
          imageFrontPath: look.imageFrontPath,
          imageBack: look.imageBack,
          imageBackPath: look.imageBackPath,
          armorBonus: look.armorBonus,
          armorPenalty: look.armorPenalty,
          speedBonus: look.speedBonus,
          speedPenalty: look.speedPenalty,
          damage: look.damage,
          isRanged: look.isRanged,
          range: look.range,
          offsetX: look.offsetX,
          offsetY: look.offsetY,
          scale: look.scale,
          rotation: look.rotation,
          accessoryName: accessory.name,
          variantName: deletedVariant?.name ?? null,
          bodyPart: accessory.bodyPart,
        },
      };
    }
    if (promotedId && !entry.detached && entry.accessoryId === accessory.id && entry.variantId === promotedId) {
      changed = true;
      return { ...entry, variantId: null };
    }
    return entry;
  });
  return changed ? next : null;
}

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

function formatAccessoryStats(accessory: SkinAccessoryLook, l: (value: string) => string) {
  const parts: string[] = [];
  if (accessory.damage) parts.push(`+${accessory.damage} ${l("daño")}`);
  if (accessory.isRanged && accessory.range) parts.push(`+${accessory.range} ${l("alcance")}`);
  if (accessory.armorBonus) parts.push(`+${accessory.armorBonus} ${l("armadura")}`);
  if (accessory.armorPenalty) parts.push(`-${accessory.armorPenalty} ${l("armadura")}`);
  if (accessory.speedBonus) parts.push(`+${accessory.speedBonus} ${l("velocidad")}`);
  if (accessory.speedPenalty) parts.push(`-${accessory.speedPenalty} ${l("velocidad")}`);
  return parts.join(" · ");
}

// Iconos PNG de game-icons.net (CC BY 3.0). Ver src/Images/skins/icons/CREDITS.md
// part-weapon.svg y part-shield.svg son propios del proyecto.
const skinIcons = import.meta.glob<string>("./Images/skins/icons/*.{png,svg}", {
  eager: true,
  import: "default",
});

function skinIcon(name: string) {
  return skinIcons[`./Images/skins/icons/${name}.png`] ?? skinIcons[`./Images/skins/icons/${name}.svg`];
}

// Ordenadas de arriba a abajo segun su posicion en el cuerpo.
const SKIN_BODY_PARTS: { id: SkinBodyPart; label: string; icon: string }[] = [
  { id: "head", label: "Cabeza", icon: "part-head" },
  { id: "neck", label: "Cuello", icon: "part-neck" },
  { id: "torso", label: "Torso", icon: "part-torso" },
  { id: "arms", label: "Brazos", icon: "part-arms" },
  { id: "legs", label: "Piernas", icon: "part-legs" },
  { id: "feet", label: "Pies", icon: "part-feet" },
  { id: "weapon", label: "Armas", icon: "part-weapon" },
  { id: "shield", label: "Escudos", icon: "part-shield" },
];

export function SkinCreator({
  l,
  userId,
  savedSkins,
  onSavedSkinsChange,
  accessories,
  onAccessoriesChange: setAccessories,
  onBack,
}: SkinCreatorProps) {
  const [selectedPart, setSelectedPart] = useState<SkinBodyPart | null>(null);
  const [isAccessoryModalOpen, setIsAccessoryModalOpen] = useState(false);
  const [isSaveSkinModalOpen, setIsSaveSkinModalOpen] = useState(false);
  const [skinNameDraft, setSkinNameDraft] = useState("");
  const [editingSkinId, setEditingSkinId] = useState<string | null>(null);
  const [isSavingSkin, setIsSavingSkin] = useState(false);
  const [skinSaveError, setSkinSaveError] = useState<string | null>(null);
  const [accessoryForm, setAccessoryForm] = useState<AccessoryForm>(emptyAccessoryForm);
  const [isSavingAccessory, setIsSavingAccessory] = useState(false);
  const [accessoryError, setAccessoryError] = useState<string[] | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isDeletingAccessory, setIsDeletingAccessory] = useState(false);
  const [equipped, setEquipped] = useState<EquippedAccessory[]>([]);
  const [formTarget, setFormTarget] = useState<FormTarget>({ kind: "accessory", accessory: null });
  const [isPlacementModalOpen, setIsPlacementModalOpen] = useState(false);
  const [variantPicker, setVariantPicker] = useState<{ accessoryId: string; anchorRect: DOMRect } | null>(null);
  // Lo que se dibuja en el maniqui: el original o la variante elegida de cada accesorio puesto.
  const equippedLooks = resolveSkinLooks(equipped, accessories);
  const pickerAccessory = variantPicker
    ? accessories.find((accessory) => accessory.id === variantPicker.accessoryId) ?? null
    : null;
  const isEditing = formTarget.kind === "accessory" ? Boolean(formTarget.accessory) : Boolean(formTarget.variant);
  const selectedPartInfo = SKIN_BODY_PARTS.find((part) => part.id === selectedPart) ?? null;
  const selectedPartAccessories = accessories.filter((accessory) => accessory.bodyPart === selectedPart);
  const formBodyPart =
    formTarget.kind === "variant" ? formTarget.accessory.bodyPart : formTarget.accessory?.bodyPart ?? selectedPart;
  const isWeaponForm = formBodyPart === "weapon";

  function openFormModal(target: FormTarget, form: AccessoryForm) {
    setVariantPicker(null);
    setFormTarget(target);
    setAccessoryForm(form);
    setAccessoryError(null);
    setIsConfirmingDelete(false);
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
      {
        ...emptyAccessoryForm,
        isRanged: accessory.isRanged,
        offsetX: accessory.offsetX,
        offsetY: accessory.offsetY,
        scale: accessory.scale,
        rotation: accessory.rotation,
      },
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
    if (isSavingAccessory || isDeletingAccessory) return;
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
      if (!current) return [...previous, { accessoryId, variantId, detached: null }];
      if (current.variantId === variantId) return previous.filter((item) => item.accessoryId !== accessoryId);
      return previous.map((item) => (item.accessoryId === accessoryId ? { accessoryId, variantId, detached: null } : item));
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
    return sumSkinStats(equippedLooks);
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
        entries: equipped,
        ...stats,
      });
      const nextSavedSkins = editingSkinId
        ? savedSkins.map((s) => (s.id === saved.id ? saved : s))
        : [...savedSkins, saved];
      onSavedSkinsChange(nextSavedSkins);
      setIsSaveSkinModalOpen(false);
      const previousSkin = editingSkinId ? savedSkins.find((s) => s.id === editingSkinId) : null;
      if (previousSkin) void deleteUnusedSavedSkinImages(previousSkin, nextSavedSkins);
    } catch (error) {
      console.error("No se pudo guardar la skin", error);
      setSkinSaveError(`${l("No se pudo guardar la skin.")}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setIsSavingSkin(false);
    }
  }

  function loadSkin(skin: SavedSkinData) {
    setEquipped(skin.entries);
  }

  async function handleDeleteSkin(skin: SavedSkinData) {
    const otherSkins = savedSkins.filter((s) => s.id !== skin.id);
    try {
      await deleteSavedSkin(userId, skin, otherSkins);
      onSavedSkinsChange(otherSkins);
    } catch (error) {
      console.error("No se pudo eliminar la skin", error);
    }
  }

  // Borra lo que se esta editando. Si es el original y tiene variantes, la mas antigua pasa a ser el original.
  async function deleteEditedItem() {
    if (isDeletingAccessory || isSavingAccessory) return;
    const accessoryId = formTarget.accessory?.id;
    const accessory = accessories.find((current) => current.id === accessoryId) ?? formTarget.accessory;
    if (!accessory) return;
    const deletedVariantId = formTarget.kind === "variant" ? formTarget.variant?.id : null;
    if (formTarget.kind === "variant" && !deletedVariantId) return;

    setIsDeletingAccessory(true);
    setAccessoryError(null);
    try {
      // Primero las skins guardadas que lo llevan puesto se quedan con una copia; si esto falla no se borra nada.
      const skinsToUpdate = savedSkins.flatMap((skin) => {
        const entries = detachDeletedEntries(skin.entries, accessory, deletedVariantId ?? null);
        return entries ? [{ ...skin, entries }] : [];
      });
      const updatedSkins = await Promise.all(skinsToUpdate.map((skin) => saveSavedSkin(userId, skin)));
      const nextSavedSkins = savedSkins.map((skin) => updatedSkins.find((updatedSkin) => updatedSkin.id === skin.id) ?? skin);
      if (updatedSkins.length > 0) onSavedSkinsChange(nextSavedSkins);
      const protectedPaths = getSavedSkinsImagePaths(nextSavedSkins);

      const updated = deletedVariantId
        ? await deleteSkinAccessoryVariant(userId, accessory, deletedVariantId, protectedPaths)
        : await deleteSkinAccessory(userId, accessory, protectedPaths);
      setAccessories((previous) =>
        updated
          ? previous.map((current) => (current.id === updated.id ? updated : current))
          : previous.filter((current) => current.id !== accessory.id),
      );
      // En el maniqui lo borrado se quita; si queda el accesorio (con otro original), se muestra el original.
      setEquipped((previous) =>
        previous.flatMap((item) => {
          if (item.detached || item.accessoryId !== accessory.id) return [item];
          if (!updated) return [];
          if (deletedVariantId && item.variantId !== deletedVariantId) return [item];
          if (!deletedVariantId && !item.variantId) return [];
          const variantStillExists = item.variantId && updated.variants.some((variant) => variant.id === item.variantId);
          return [{ ...item, variantId: variantStillExists ? item.variantId : null }];
        }),
      );
      setIsPlacementModalOpen(false);
      setIsAccessoryModalOpen(false);
    } catch (error) {
      console.error("No se pudo eliminar", error);
      setAccessoryError([
        l(formTarget.kind === "variant" ? "No se pudo eliminar la variante." : "No se pudo eliminar el accesorio."),
        `${l("Detalle")}: ${error instanceof Error ? error.message : String(error)}`,
      ]);
    } finally {
      setIsDeletingAccessory(false);
      setIsConfirmingDelete(false);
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
          ...formToLook(accessoryForm, formTarget.variant, isWeaponForm),
          id: formTarget.variant?.id ?? "",
        });
      } else {
        const previous = formTarget.accessory;
        saved = await saveSkinAccessory(
          userId,
          {
            ...formToLook(accessoryForm, previous, isWeaponForm),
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
                    <SkinPreview className="skinSavedItemPreview" looks={resolveSkinLooks(skin.entries, accessories)} />
                    <span className="skinSavedItemText">
                      <strong>{skin.name}</strong>
                      <small>{formatSkinStats(getLiveSkinStats(skin, accessories), l)}</small>
                      <small>{skin.entries.length} {l(skin.entries.length === 1 ? "accesorio" : "accesorios")}</small>
                    </span>
                  </button>
                  <div className="skinSavedItemActions">
                    <button onClick={() => openSaveSkinModal(skin.id)} title={l("Sobrescribir")}>
                      {l("Sobrescribir")}
                    </button>
                    <button onClick={() => void handleDeleteSkin(skin)} title={l("Eliminar")}>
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
        <SkinPreview looks={equippedLooks} alt={l("Maniqui base")} />
        {(equipped.length >= 2 || equipped.some((item) => item.detached)) && (
          <div className="skinLayerOrder">
            <small className="skinLayerOrderLabel">{l("Orden de capas")}</small>
            <div className="skinLayerOrderList">
              {[...equipped].reverse().map((item) => {
                const resolved = resolveSkinLooks([item], accessories)[0];
                if (!resolved) return null;
                const realIndex = equipped.indexOf(item);
                const isFirst = realIndex === equipped.length - 1;
                const isLast = realIndex === 0;
                return (
                  <div className={`skinLayerOrderItem${resolved.isDetached ? " detached" : ""}`} key={item.accessoryId}>
                    <button
                      className="skinLayerOrderArrow"
                      disabled={isFirst}
                      onClick={() => moveEquipped(realIndex, 1)}
                    >
                      &lsaquo;
                    </button>
                    <div
                      className="skinLayerOrderContent"
                      title={resolved.isDetached ? l("Objeto eliminado: solo existe en esta skin") : undefined}
                    >
                      <AccessoryThumb
                        className="skinLayerOrderThumb"
                        imageFront={resolved.look.imageFront}
                        imageBack={resolved.look.imageBack}
                      />
                      <small>{resolved.name}</small>
                      {resolved.isDetached && (
                        <button
                          className="skinLayerOrderRemove"
                          onClick={() => setEquipped((previous) => previous.filter((current) => current !== item))}
                        >
                          {l("Quitar")}
                        </button>
                      )}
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
                        {accessory.bodyPart === "weapon" && (
                          <small className={`skinWeaponType${accessory.isRanged ? " ranged" : ""}`}>
                            {accessory.isRanged ? l("A distancia") : l("Cuerpo a cuerpo")}
                          </small>
                        )}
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
              {isWeaponForm ? (
                <>
                  <label className="skinAccessoryStatsFull">
                    {l("Daño que suma")}
                    <input
                      min={0}
                      type="number"
                      value={accessoryForm.damage}
                      onChange={(event) => setAccessoryForm((previous) => ({ ...previous, damage: event.target.value }))}
                    />
                  </label>
                  <label className="skinAccessoryStatsFull skinWeaponRangedToggle">
                    <input
                      type="checkbox"
                      checked={accessoryForm.isRanged}
                      onChange={(event) => setAccessoryForm((previous) => ({ ...previous, isRanged: event.target.checked }))}
                    />
                    {l("Arma a distancia (tiene alcance)")}
                  </label>
                  {accessoryForm.isRanged && (
                    <label className="skinAccessoryStatsFull">
                      {l("Alcance que suma")}
                      <input
                        min={0}
                        type="number"
                        value={accessoryForm.range}
                        onChange={(event) => setAccessoryForm((previous) => ({ ...previous, range: event.target.value }))}
                      />
                    </label>
                  )}
                </>
              ) : (
                <>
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
                </>
              )}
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
            {isEditing && (
              <div className="skinAccessoryDelete">
                {isConfirmingDelete ? (
                  <>
                    <p>
                      {formTarget.kind === "variant"
                        ? l("¿Eliminar esta variante?")
                        : formTarget.accessory && formTarget.accessory.variants.length > 0
                          ? `${l("¿Eliminar el original? Pasara a ser el original la variante")} "${formTarget.accessory.variants[0].name}".`
                          : l("¿Eliminar este accesorio?")}
                    </p>
                    <div className="skinAccessoryDeleteActions">
                      <button type="button" disabled={isDeletingAccessory} onClick={() => setIsConfirmingDelete(false)}>
                        {l("Cancelar")}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={isDeletingAccessory}
                        onClick={() => void deleteEditedItem()}
                      >
                        {isDeletingAccessory ? l("Eliminando...") : l("Eliminar")}
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    className="danger"
                    disabled={isSavingAccessory}
                    onClick={() => setIsConfirmingDelete(true)}
                  >
                    {formTarget.kind === "variant" ? l("Eliminar variante") : l("Eliminar accesorio")}
                  </button>
                )}
              </div>
            )}
            <button className="primary" disabled={isSavingAccessory || isDeletingAccessory} onClick={() => void submitAccessory()}>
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
              {equipped.length} {l(equipped.length === 1 ? "accesorio" : "accesorios")} · {formatSkinStats(computeSkinStats(), l)}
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
