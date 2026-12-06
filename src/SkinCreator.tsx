import { useEffect, useState } from "react";
import mannequinBackgroundImage from "./Images/SkinMannequin.png";
import mannequinCutoutImage from "./Images/SkinMannequinCutout.png";
import {
  listSkinAccessories,
  saveSkinAccessory,
  SkinAccessorySaveError,
  type SkinAccessoryData,
  type SkinAccessoryLayer,
  type SkinBodyPart,
} from "./storage";

type SkinCreatorProps = {
  l: (value: string) => string;
  userId: string;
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
};

const emptyAccessoryForm: AccessoryForm = {
  name: "",
  imageFront: null,
  imageBack: null,
  armorBonus: "0",
  armorPenalty: "0",
  speedBonus: "0",
  speedPenalty: "0",
};

function parseStat(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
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

function formatAccessoryStats(accessory: SkinAccessoryData, l: (value: string) => string) {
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

type SkinOption = { label: string; icon: string };

// Ordenadas de arriba a abajo segun su posicion en el cuerpo.
// Las opciones de cada parte aun no se pueden seleccionar.
const SKIN_BODY_PARTS: { id: SkinBodyPart; label: string; icon: string; options: SkinOption[] }[] = [
  {
    id: "head",
    label: "Cabeza",
    icon: "part-head",
    options: [
      { label: "Pelo", icon: "hair" },
      { label: "Casco", icon: "helmet" },
      { label: "Mascara", icon: "mask" },
    ],
  },
  {
    id: "neck",
    label: "Cuello",
    icon: "part-neck",
    options: [
      { label: "Collar", icon: "necklace" },
      { label: "Gorjal", icon: "gorget" },
    ],
  },
  {
    id: "torso",
    label: "Torso",
    icon: "part-torso",
    options: [
      { label: "Camiseta", icon: "shirt" },
      { label: "Armadura", icon: "armor" },
      { label: "Manto", icon: "cloak" },
    ],
  },
  {
    id: "arms",
    label: "Brazos",
    icon: "part-arms",
    options: [
      { label: "Hombreras", icon: "pauldrons" },
      { label: "Brazales", icon: "bracers" },
      { label: "Guantes", icon: "gloves" },
    ],
  },
  {
    id: "legs",
    label: "Piernas",
    icon: "part-legs",
    options: [
      { label: "Pantalones", icon: "trousers" },
      { label: "Grebas", icon: "greaves" },
    ],
  },
  {
    id: "feet",
    label: "Pies",
    icon: "part-feet",
    options: [
      { label: "Botas", icon: "boots" },
      { label: "Sandalias", icon: "sandals" },
    ],
  },
];

export function SkinCreator({ l, userId, onBack }: SkinCreatorProps) {
  const [selectedPart, setSelectedPart] = useState<SkinBodyPart | null>(null);
  const [accessories, setAccessories] = useState<SkinAccessoryData[]>([]);
  const [isAccessoryModalOpen, setIsAccessoryModalOpen] = useState(false);
  const [accessoryForm, setAccessoryForm] = useState<AccessoryForm>(emptyAccessoryForm);
  const [isSavingAccessory, setIsSavingAccessory] = useState(false);
  const [accessoryError, setAccessoryError] = useState<string[] | null>(null);
  const [equippedAccessoryIds, setEquippedAccessoryIds] = useState<string[]>([]);
  const equippedAccessories = equippedAccessoryIds
    .map((id) => accessories.find((accessory) => accessory.id === id))
    .filter((accessory): accessory is SkinAccessoryData => Boolean(accessory));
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

  function openAccessoryModal() {
    setAccessoryForm(emptyAccessoryForm);
    setAccessoryError(null);
    setIsAccessoryModalOpen(true);
  }

  function closeAccessoryModal() {
    if (isSavingAccessory) return;
    setIsAccessoryModalOpen(false);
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

  function toggleEquippedAccessory(accessoryId: string) {
    setEquippedAccessoryIds((previous) =>
      previous.includes(accessoryId) ? previous.filter((id) => id !== accessoryId) : [...previous, accessoryId],
    );
  }

  async function submitAccessory() {
    if (!selectedPart || isSavingAccessory) return;
    if (!accessoryForm.name.trim()) {
      setAccessoryError([l("El accesorio necesita un nombre.")]);
      return;
    }
    if (!accessoryForm.imageFront && !accessoryForm.imageBack) {
      setAccessoryError([l("El accesorio necesita al menos una imagen (delantera o trasera).")]);
      return;
    }

    setIsSavingAccessory(true);
    setAccessoryError(null);
    try {
      const saved = await saveSkinAccessory(userId, {
        id: "",
        bodyPart: selectedPart,
        name: accessoryForm.name.trim(),
        imageFront: accessoryForm.imageFront,
        imageFrontPath: null,
        imageBack: accessoryForm.imageBack,
        imageBackPath: null,
        armorBonus: parseStat(accessoryForm.armorBonus),
        armorPenalty: parseStat(accessoryForm.armorPenalty),
        speedBonus: parseStat(accessoryForm.speedBonus),
        speedPenalty: parseStat(accessoryForm.speedPenalty),
      });
      setAccessories((previous) => [...previous, saved]);
      setIsAccessoryModalOpen(false);
    } catch (error) {
      console.error("No se pudo guardar el accesorio", error);
      setAccessoryError([l("No se pudo guardar el accesorio."), ...describeSaveError(error, l)]);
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
      </aside>

      <section className="skinCreatorStage">
        {/* Capas de abajo a arriba: fondo, accesorios traseros, maniqui sin fondo, accesorios delanteros */}
        <div className="skinCreatorLayers">
          <img className="skinCreatorLayer" src={mannequinBackgroundImage} alt={l("Maniqui base")} draggable={false} />
          {equippedAccessories.map(
            (accessory) =>
              accessory.imageBack && (
                <img
                  key={`back-${accessory.id}`}
                  className="skinCreatorLayer"
                  src={accessory.imageBack}
                  alt=""
                  draggable={false}
                />
              ),
          )}
          <img className="skinCreatorLayer" src={mannequinCutoutImage} alt="" draggable={false} />
          {equippedAccessories.map(
            (accessory) =>
              accessory.imageFront && (
                <img
                  key={`front-${accessory.id}`}
                  className="skinCreatorLayer"
                  src={accessory.imageFront}
                  alt=""
                  draggable={false}
                />
              ),
          )}
        </div>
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
              {selectedPartInfo.options.map((option) => (
                <button key={option.label} disabled title={l("Proximamente")}>
                  <img className="skinCreatorIcon" src={skinIcon(option.icon)} alt="" draggable={false} />
                  <span>{l(option.label)}</span>
                </button>
              ))}
              {selectedPartAccessories.map((accessory) => (
                <button
                  className={`skinAccessoryItem${equippedAccessoryIds.includes(accessory.id) ? " selected" : ""}`}
                  key={accessory.id}
                  onClick={() => toggleEquippedAccessory(accessory.id)}
                  title={equippedAccessoryIds.includes(accessory.id) ? l("Quitar del maniqui") : l("Poner en el maniqui")}
                >
                  {accessory.imageFront || accessory.imageBack ? (
                    <img
                      className="skinAccessoryThumb"
                      src={accessory.imageFront ?? accessory.imageBack ?? ""}
                      alt=""
                      draggable={false}
                    />
                  ) : (
                    <span className="skinAccessoryThumb placeholder" />
                  )}
                  <div className="skinAccessoryInfo">
                    <strong>{accessory.name}</strong>
                    <small>{formatAccessoryStats(accessory, l) || l("Sin modificadores")}</small>
                  </div>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="emptyText">{l("Selecciona una parte del cuerpo.")}</p>
        )}
      </aside>

      {isAccessoryModalOpen && selectedPartInfo && (
        <div className="modalBackdrop" onMouseDown={closeAccessoryModal}>
          <div className="modalPanel" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>
                {l("Nuevo accesorio")} · {l(selectedPartInfo.label)}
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
              {isSavingAccessory ? l("Guardando...") : l("Guardar accesorio")}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
