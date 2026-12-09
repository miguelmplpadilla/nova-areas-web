import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { cloudStorage, db } from "./firebase";
import type {
  BattlePhase,
  GridState,
  NationData,
  NationEraData,
  Point,
  SavedUnitData,
  Team,
  TeamNationSelection,
  TokenData,
  UnitData,
} from "./types";
import { DEFAULT_UNIT_STAMINA, getBaseAmmoForTokens } from "./gameLogic";

const TOKENS_KEY = "NovaAreas.TokensList";
const UNITS_KEY = "NovaAreas.UnitsList";
const NATIONS_KEY = "NovaAreas.NationsList";
const TEAM_NATIONS_KEY = "NovaAreas.TeamNations";
const emptyTeamNationSelection: TeamNationSelection = { nationId: "", eraId: "" };
const RESET_ON_OPEN_KEYS = [
  "NovaAreas.GridState",
  "NovaAreas.BoardUnits",
  "NovaAreas.BackgroundImage",
] as const;

export type UserLibraryData = {
  tokens: TokenData[];
  savedUnits: SavedUnitData[];
  nations: NationData[];
};

export type BattleData = {
  id: string;
  title: string;
  grid: GridState;
  backgroundImage: string | null;
  backgroundImagePath?: string | null;
  backgroundImageMode?: BattleBackgroundImageMode;
  boardUnits: UnitData[];
  teamNations: Record<Team, TeamNationSelection>;
  currentTeam: Team;
  battleTurnTeam: Team;
  battlePhase: BattlePhase;
  isBattleStarted: boolean;
  currentLayer: number;
  revealedCellsByTeam: Record<Team, string[]>;
  movedUnitIds: string[];
  attackedUnitIds: string[];
  victoryState: BattleVictoryData | null;
  selectedUnitId: string | null;
  movingUnitId: string | null;
  attackingUnitId: string | null;
  attackTargetUnitId: string | null;
  movementPath: Point[];
  pendingMovementRoutes: BattlePendingMovementRoute[];
  pendingAttackTargets?: BattlePendingAttackTarget[];
  battleInitialTeamTokenCounts?: Record<Team, number>;
  appliedTeamMoraleLossThresholds?: Record<Team, number[]>;
  battleLog?: unknown[];
  battleTurnNumber?: number;
};

export type BattleBackgroundImageMode = "default" | "custom" | "none";

export type BattleVictoryData = {
  winnerTeam: Team;
  defeatedTeam: Team;
  reason: "elimination" | "surrender";
};

export type BattlePendingMovementRoute = {
  unitId: string;
  points: Point[];
};

export type BattlePendingAttackTarget = {
  attackerId: string;
  targetId: string;
};

export type BattleSummary = {
  id: string;
  title: string;
  updatedAt: string;
};

export function loadTokens(userId?: string): TokenData[] {
  return readJson<Partial<TokenData>[]>(getStorageKey(TOKENS_KEY, userId), []).map(normalizeToken);
}

export function saveTokens(tokens: TokenData[], userId?: string) {
  writeJson(getStorageKey(TOKENS_KEY, userId), tokens);
}

export function loadSavedUnits(userId?: string): SavedUnitData[] {
  return readJson<StoredSavedUnit[]>(getStorageKey(UNITS_KEY, userId), []).map(normalizeUnit);
}

export function saveSavedUnits(units: SavedUnitData[], userId?: string) {
  writeJson(getStorageKey(UNITS_KEY, userId), units.map(normalizeUnit));
}

export function loadNations(userId?: string): NationData[] {
  return readJson<NationData[]>(getStorageKey(NATIONS_KEY, userId), []).map(normalizeNation);
}

export function saveNations(nations: NationData[], userId?: string) {
  writeJson(getStorageKey(NATIONS_KEY, userId), nations);
}

export async function loadUserLibrary(userId: string): Promise<UserLibraryData | null> {
  if (!db) return null;

  const snapshot = await getDoc(getUserLibraryDoc(userId));
  if (!snapshot.exists()) return null;

  return resolveUserLibraryImages(userId, normalizeUserLibrary(snapshot.data()));
}

export async function saveUserLibrary(userId: string, library: UserLibraryData) {
  if (!db) throw new Error("Firestore no esta configurado.");

  const cloudLibrary = await prepareUserLibraryForCloud(userId, library);

  await setDoc(
    getUserLibraryDoc(userId),
    {
      ...cloudLibrary,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function listUserBattles(userId: string): Promise<BattleSummary[]> {
  if (!db) throw new Error("Firestore no esta configurado.");

  const battlesQuery = query(collection(db, "users", userId, "battles"), orderBy("updatedAt", "desc"));
  const snapshot = await getDocs(battlesQuery);

  return snapshot.docs.map((battleDoc) => {
    const data = battleDoc.data() as Partial<StoredBattleData>;
    return {
      id: battleDoc.id,
      title: typeof data.title === "string" && data.title ? data.title : "Batalla sin nombre",
      updatedAt: formatFirestoreDate(data.updatedAt),
    };
  });
}

export async function loadUserBattle(userId: string, battleId: string): Promise<BattleData | null> {
  if (!db) throw new Error("Firestore no esta configurado.");

  const snapshot = await getDoc(getUserBattleDoc(userId, battleId));
  if (!snapshot.exists()) return null;

  const data = snapshot.data() as StoredBattleData;
  const parsedState = parseBattleState(data.stateJson);

  return resolveBattleImages(
    userId,
    normalizeBattleData({
      ...parsedState,
      id: snapshot.id,
      title: typeof data.title === "string" && data.title ? data.title : parsedState.title,
      backgroundImagePath:
        typeof data.backgroundImagePath === "string" ? data.backgroundImagePath : parsedState.backgroundImagePath,
    }),
  );
}

export async function saveUserBattle(userId: string, battle: BattleData): Promise<string> {
  if (!db) throw new Error("Firestore no esta configurado.");

  const battleId = battle.id || crypto.randomUUID();
  const cloudBattle = await prepareBattleForCloud(userId, { ...battle, id: battleId });

  await setDoc(
    getUserBattleDoc(userId, battleId),
    {
      title: cloudBattle.title,
      stateJson: JSON.stringify(cloudBattle),
      backgroundImagePath: cloudBattle.backgroundImagePath ?? null,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  return battleId;
}

export async function deleteUserBattle(userId: string, battleId: string) {
  if (!db) throw new Error("Firestore no esta configurado.");

  const battle = await loadUserBattle(userId, battleId);
  await deleteDoc(getUserBattleDoc(userId, battleId));

  if (battle?.backgroundImagePath && cloudStorage) {
    await deleteObject(ref(cloudStorage, battle.backgroundImagePath)).catch(() => undefined);
  }
}

// "weapon" es la unica categoria con daño y la unica sin armadura.
export type SkinBodyPart = "head" | "neck" | "torso" | "arms" | "legs" | "feet" | "weapon" | "shield";

export type SkinAccessoryLayer = "front" | "back";

// Campos comunes a un accesorio y a cada una de sus variantes.
export type SkinAccessoryLook = {
  name: string;
  imageFront: string | null;
  imageFrontPath: string | null;
  imageBack: string | null;
  imageBackPath: string | null;
  // En un accesorio son sus valores; en una variante se suman/restan a los del accesorio original.
  armorBonus: number;
  armorPenalty: number;
  speedBonus: number;
  speedPenalty: number;
  // Solo lo usan las armas. El daño y el alcance solo suman.
  damage: number;
  // true = arma a distancia (con alcance); false = cuerpo a cuerpo.
  isRanged: boolean;
  range: number;
  // Posicion (en % del tamaño del maniqui), escala y rotacion que se aplican a las dos imagenes a la vez.
  offsetX: number;
  offsetY: number;
  scale: number;
  rotation: number;
};

export type SkinAccessoryVariantData = SkinAccessoryLook & { id: string };

export type SkinAccessoryData = SkinAccessoryLook & {
  id: string;
  bodyPart: SkinBodyPart;
  variants: SkinAccessoryVariantData[];
};

// Copia de un accesorio/variante que se ha borrado pero que una skin guardada sigue llevando puesto.
// Sus imagenes no se borran de Storage mientras alguna skin la use.
export type DetachedSkinLook = SkinAccessoryLook & {
  accessoryName: string;
  variantName: string | null;
  bodyPart: SkinBodyPart;
};

// Skin guardada: una combinacion de accesorios equipados con sus variantes y orden de capas.
// Si `detached` no es null, el objeto ya no existe y se dibuja con esa copia (accessoryId es entonces un id propio).
export type SavedSkinEntry = {
  accessoryId: string;
  variantId: string | null;
  detached: DetachedSkinLook | null;
};

export type SavedSkinData = {
  id: string;
  name: string;
  entries: SavedSkinEntry[];
  totalArmorBonus: number;
  totalArmorPenalty: number;
  totalSpeedBonus: number;
  totalSpeedPenalty: number;
  totalDamage: number;
  totalRange: number;
};

export const SKIN_ACCESSORY_MIN_SCALE = 0.1;
export const SKIN_ACCESSORY_MAX_SCALE = 3;

function getUserSkinAccessoriesCollection(userId: string) {
  return collection(db!, "users", userId, "skinAccessories");
}

async function resolveStorageUrl(path: string | null) {
  if (!path || !cloudStorage) return null;

  try {
    return await getDownloadURL(ref(cloudStorage, path));
  } catch {
    return null;
  }
}

async function resolveLookImages<T extends SkinAccessoryLook>(look: T): Promise<T> {
  const [imageFront, imageBack] = await Promise.all([
    resolveStorageUrl(look.imageFrontPath),
    resolveStorageUrl(look.imageBackPath),
  ]);
  return { ...look, imageFront, imageBack };
}

export async function listSkinAccessories(userId: string): Promise<SkinAccessoryData[]> {
  if (!db) throw new Error("Firestore no esta configurado.");

  const accessoriesQuery = query(getUserSkinAccessoriesCollection(userId), orderBy("createdAt", "asc"));
  const snapshot = await getDocs(accessoriesQuery);

  return Promise.all(
    snapshot.docs.map(async (accessoryDoc) => {
      const accessory = await resolveLookImages(normalizeSkinAccessory({ ...accessoryDoc.data(), id: accessoryDoc.id }));
      return { ...accessory, variants: await Promise.all(accessory.variants.map(resolveLookImages)) };
    }),
  );
}

export type SkinAccessorySaveStage = "config" | "compress" | "upload" | "firestore";

export class SkinAccessorySaveError extends Error {
  stage: SkinAccessorySaveStage;
  layer: SkinAccessoryLayer | null;
  code: string | null;
  cause: unknown;

  constructor(stage: SkinAccessorySaveStage, cause: unknown, message?: string, layer: SkinAccessoryLayer | null = null) {
    const code =
      typeof cause === "object" && cause && "code" in cause && typeof cause.code === "string" ? cause.code : null;
    const causeMessage = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
    super(message || causeMessage || "Error desconocido");
    this.name = "SkinAccessorySaveError";
    this.stage = stage;
    this.layer = layer;
    this.code = code;
    this.cause = cause;
  }
}

async function uploadSkinAccessoryImage(
  source: string | null,
  currentPath: string | null,
  destinationPath: string,
  layer: SkinAccessoryLayer,
) {
  if (!source) return null;
  if (currentPath && !source.startsWith("data:") && !source.startsWith("blob:")) return currentPath;

  let blob: Blob;
  try {
    blob = await compressImageSource(source);
  } catch (error) {
    throw new SkinAccessorySaveError("compress", error, undefined, layer);
  }

  try {
    await uploadBytes(ref(cloudStorage!, destinationPath), blob, { contentType: blob.type });
  } catch (error) {
    throw new SkinAccessorySaveError("upload", error, undefined, layer);
  }

  return destinationPath;
}

// Sube las imagenes nuevas de un accesorio o variante. Nombre unico por subida para evitar la cache del navegador.
async function uploadLookImages(look: SkinAccessoryLook, basePath: string) {
  const uploadStamp = Date.now();
  const imageFrontPath = await uploadSkinAccessoryImage(
    look.imageFront,
    look.imageFrontPath,
    `${basePath}-front-${uploadStamp}.webp`,
    "front",
  );
  const imageBackPath = await uploadSkinAccessoryImage(
    look.imageBack,
    look.imageBackPath,
    `${basePath}-back-${uploadStamp}.webp`,
    "back",
  );
  return { imageFrontPath, imageBackPath };
}

// Borra de Storage las imagenes que tenia `previous` y ya no se usan. Si falla solo queda un archivo huerfano.
async function deleteUnusedLookImages(
  previous: SkinAccessoryLook | null,
  current: (string | null)[],
  protectedPaths: Set<string> = new Set(),
) {
  if (!previous || !cloudStorage) return;
  const storage = cloudStorage;
  const stillUsed = new Set<string | null>([...current, ...protectedPaths]);
  const unusedPaths = [previous.imageFrontPath, previous.imageBackPath].filter(
    (path): path is string => Boolean(path) && !stillUsed.has(path),
  );
  await Promise.all(unusedPaths.map((path) => deleteObject(ref(storage, path)).catch(() => undefined)));
}

function getStoredLookFields(look: SkinAccessoryLook) {
  return {
    name: look.name,
    imageFrontPath: look.imageFrontPath,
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
  };
}

/**
 * Crea un accesorio nuevo (sin `id`) o actualiza uno existente. Sus variantes no se tocan.
 * Al editar, `previous` es el accesorio tal y como estaba guardado: sus imagenes que ya no se usen se borran de Storage.
 */
export async function saveSkinAccessory(
  userId: string,
  accessory: SkinAccessoryData,
  previous: SkinAccessoryData | null = null,
): Promise<SkinAccessoryData> {
  if (!db) throw new SkinAccessorySaveError("config", null, "Firestore no esta configurado.");
  if (!cloudStorage) throw new SkinAccessorySaveError("config", null, "Firebase Storage no esta configurado.");

  const isNew = !accessory.id;
  const accessoryId = accessory.id || crypto.randomUUID();
  const normalized = normalizeSkinAccessory({ ...accessory, id: accessoryId });
  const paths = await uploadLookImages(normalized, `users/${userId}/skins/accessories/${accessoryId}`);
  const saved: SkinAccessoryData = { ...normalized, ...paths, variants: accessory.variants };

  try {
    await setDoc(
      doc(getUserSkinAccessoriesCollection(userId), accessoryId),
      {
        bodyPart: saved.bodyPart,
        ...getStoredLookFields(saved),
        // Campo de la version con una sola imagen; se limpia para que no reaparezca como imagen delantera.
        imagePath: null,
        ...(isNew ? { variants: [], createdAt: serverTimestamp() } : { updatedAt: serverTimestamp() }),
      },
      { merge: true },
    );
  } catch (error) {
    throw new SkinAccessorySaveError("firestore", error);
  }

  await deleteUnusedLookImages(previous, [paths.imageFrontPath, paths.imageBackPath]);
  return saved;
}

/**
 * Crea (sin `id`) o actualiza una variante de `accessory` y devuelve el accesorio con la lista de variantes actualizada.
 */
export async function saveSkinAccessoryVariant(
  userId: string,
  accessory: SkinAccessoryData,
  variant: SkinAccessoryVariantData,
): Promise<SkinAccessoryData> {
  if (!db) throw new SkinAccessorySaveError("config", null, "Firestore no esta configurado.");
  if (!cloudStorage) throw new SkinAccessorySaveError("config", null, "Firebase Storage no esta configurado.");

  const variantId = variant.id || crypto.randomUUID();
  const previous = accessory.variants.find((current) => current.id === variant.id) ?? null;
  const normalized = normalizeSkinAccessoryVariant({ ...variant, id: variantId });
  const paths = await uploadLookImages(
    normalized,
    `users/${userId}/skins/accessories/${accessory.id}/variants/${variantId}`,
  );
  const saved: SkinAccessoryVariantData = { ...normalized, ...paths };
  const variants = previous
    ? accessory.variants.map((current) => (current.id === variantId ? saved : current))
    : [...accessory.variants, saved];

  try {
    await setDoc(
      doc(getUserSkinAccessoriesCollection(userId), accessory.id),
      {
        // Solo se guardan las rutas de Storage, nunca las URLs ni las imagenes en base64.
        variants: variants.map((current) => ({ id: current.id, ...getStoredLookFields(current) })),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    throw new SkinAccessorySaveError("firestore", error);
  }

  await deleteUnusedLookImages(previous, [paths.imageFrontPath, paths.imageBackPath]);
  return { ...accessory, variants };
}

/**
 * Elimina el original de un accesorio. Si tiene variantes, la mas antigua pasa a ser el original
 * (conserva el id del accesorio, asi que las skins que lo usaban siguen funcionando) y se devuelve el accesorio actualizado.
 * Si no tiene variantes se borra el documento entero y se devuelve null.
 */
export async function deleteSkinAccessory(
  userId: string,
  accessory: SkinAccessoryData,
  protectedPaths: Set<string> = new Set(),
): Promise<SkinAccessoryData | null> {
  if (!db) throw new Error("Firestore no esta configurado.");

  const accessoryDoc = doc(getUserSkinAccessoriesCollection(userId), accessory.id);
  const [promoted, ...remainingVariants] = accessory.variants;

  if (!promoted) {
    await deleteDoc(accessoryDoc);
    await deleteUnusedLookImages(accessory, [], protectedPaths);
    return null;
  }

  const { id: _promotedId, ...promotedLook } = promoted;
  const updated: SkinAccessoryData = { ...accessory, ...promotedLook, variants: remainingVariants };

  await setDoc(
    accessoryDoc,
    {
      ...getStoredLookFields(updated),
      imagePath: null,
      variants: remainingVariants.map((current) => ({ id: current.id, ...getStoredLookFields(current) })),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  // Las imagenes de la variante ascendida siguen en su ruta de variante; solo sobran las del original borrado.
  await deleteUnusedLookImages(accessory, [updated.imageFrontPath, updated.imageBackPath], protectedPaths);
  return updated;
}

/** Elimina una variante y devuelve el accesorio con la lista de variantes actualizada. */
export async function deleteSkinAccessoryVariant(
  userId: string,
  accessory: SkinAccessoryData,
  variantId: string,
  protectedPaths: Set<string> = new Set(),
): Promise<SkinAccessoryData> {
  if (!db) throw new Error("Firestore no esta configurado.");

  const removed = accessory.variants.find((current) => current.id === variantId) ?? null;
  const variants = accessory.variants.filter((current) => current.id !== variantId);

  await setDoc(
    doc(getUserSkinAccessoriesCollection(userId), accessory.id),
    {
      variants: variants.map((current) => ({ id: current.id, ...getStoredLookFields(current) })),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  await deleteUnusedLookImages(removed, [], protectedPaths);
  return { ...accessory, variants };
}

// --- Skins guardadas ---

function getUserSavedSkinsCollection(userId: string) {
  return collection(db!, "users", userId, "savedSkins");
}

async function resolveSavedSkinImages(skin: SavedSkinData): Promise<SavedSkinData> {
  const entries = await Promise.all(
    skin.entries.map(async (entry) => (entry.detached ? { ...entry, detached: await resolveLookImages(entry.detached) } : entry)),
  );
  return { ...skin, entries };
}

export async function listSavedSkins(userId: string): Promise<SavedSkinData[]> {
  if (!db) throw new Error("Firestore no esta configurado.");

  const skinsQuery = query(getUserSavedSkinsCollection(userId), orderBy("createdAt", "asc"));
  const snapshot = await getDocs(skinsQuery);

  return Promise.all(
    snapshot.docs.map((skinDoc) => resolveSavedSkinImages(normalizeSavedSkin({ ...skinDoc.data(), id: skinDoc.id }))),
  );
}

// Rutas de Storage de las copias que guardan las skins: no se pueden borrar mientras alguna skin las use.
export function getSavedSkinsImagePaths(skins: SavedSkinData[]): Set<string> {
  const paths = new Set<string>();
  for (const skin of skins) {
    for (const entry of skin.entries) {
      if (entry.detached?.imageFrontPath) paths.add(entry.detached.imageFrontPath);
      if (entry.detached?.imageBackPath) paths.add(entry.detached.imageBackPath);
    }
  }
  return paths;
}

export async function saveSavedSkin(userId: string, skin: SavedSkinData): Promise<SavedSkinData> {
  if (!db) throw new Error("Firestore no esta configurado.");

  const skinId = skin.id || crypto.randomUUID();
  const normalized = normalizeSavedSkin({ ...skin, id: skinId });
  const isNew = !skin.id;

  await setDoc(
    doc(getUserSavedSkinsCollection(userId), skinId),
    {
      name: normalized.name,
      entries: normalized.entries.map((entry) => ({
        accessoryId: entry.accessoryId,
        variantId: entry.variantId,
        // Solo las rutas de Storage, nunca las URLs.
        detached: entry.detached
          ? {
              ...getStoredLookFields(entry.detached),
              accessoryName: entry.detached.accessoryName,
              variantName: entry.detached.variantName,
              bodyPart: entry.detached.bodyPart,
            }
          : null,
      })),
      totalArmorBonus: normalized.totalArmorBonus,
      totalArmorPenalty: normalized.totalArmorPenalty,
      totalSpeedBonus: normalized.totalSpeedBonus,
      totalSpeedPenalty: normalized.totalSpeedPenalty,
      totalDamage: normalized.totalDamage,
      totalRange: normalized.totalRange,
      ...(isNew ? { createdAt: serverTimestamp() } : { updatedAt: serverTimestamp() }),
    },
    { merge: true },
  );

  // Se devuelven las URLs ya resueltas que traia la skin (normalize no las pierde, pero las nuevas copias pueden no tenerlas).
  return resolveSavedSkinImages(normalized);
}

/**
 * Borra una skin. Las imagenes de sus objetos borrados (copias) que no use ninguna otra skin se borran de Storage;
 * `otherSkins` son el resto de skins guardadas.
 */
export async function deleteSavedSkin(userId: string, skin: SavedSkinData, otherSkins: SavedSkinData[]): Promise<void> {
  if (!db) throw new Error("Firestore no esta configurado.");

  await deleteDoc(doc(getUserSavedSkinsCollection(userId), skin.id));
  await deleteUnusedSavedSkinImages(skin, otherSkins);
}

/**
 * Borra de Storage las imagenes de las copias de `previousSkin` que ya no usa ninguna de `currentSkins`
 * (por ejemplo, al sobrescribir una skin quitando un objeto borrado). Esas imagenes no las usa ningun accesorio.
 */
export async function deleteUnusedSavedSkinImages(previousSkin: SavedSkinData, currentSkins: SavedSkinData[]) {
  if (!cloudStorage) return;
  const storage = cloudStorage;
  const stillUsed = getSavedSkinsImagePaths(currentSkins);
  const unused = [...getSavedSkinsImagePaths([previousSkin])].filter((path) => !stillUsed.has(path));
  await Promise.all(unused.map((path) => deleteObject(ref(storage, path)).catch(() => undefined)));
}

function normalizeSavedSkin(value: unknown): SavedSkinData {
  const skin = typeof value === "object" && value ? (value as Partial<SavedSkinData>) : {};

  return {
    id: typeof skin.id === "string" && skin.id ? skin.id : "",
    name: typeof skin.name === "string" && skin.name ? skin.name : "Skin",
    entries: Array.isArray(skin.entries)
      ? skin.entries
          .map((entry: unknown) => {
            const e = typeof entry === "object" && entry ? (entry as Partial<SavedSkinEntry>) : {};
            return {
              accessoryId: typeof e.accessoryId === "string" ? e.accessoryId : "",
              variantId: typeof e.variantId === "string" ? e.variantId : null,
              detached: normalizeDetachedSkinLook(e.detached),
            };
          })
          .filter((entry) => entry.accessoryId)
      : [],
    totalArmorBonus: getFiniteNumber(skin.totalArmorBonus, 0),
    totalArmorPenalty: getFiniteNumber(skin.totalArmorPenalty, 0),
    totalSpeedBonus: getFiniteNumber(skin.totalSpeedBonus, 0),
    totalSpeedPenalty: getFiniteNumber(skin.totalSpeedPenalty, 0),
    totalDamage: getFiniteNumber(skin.totalDamage, 0),
    totalRange: getFiniteNumber(skin.totalRange, 0),
  };
}

function normalizeDetachedSkinLook(value: unknown): DetachedSkinLook | null {
  if (typeof value !== "object" || !value) return null;
  const detached = value as Partial<DetachedSkinLook>;
  const bodyParts: SkinBodyPart[] = ["head", "neck", "torso", "arms", "legs", "feet", "weapon", "shield"];

  return {
    ...normalizeSkinAccessoryLook(detached),
    accessoryName: typeof detached.accessoryName === "string" ? detached.accessoryName : "",
    variantName: typeof detached.variantName === "string" && detached.variantName ? detached.variantName : null,
    bodyPart: bodyParts.includes(detached.bodyPart as SkinBodyPart) ? (detached.bodyPart as SkinBodyPart) : "head",
  };
}

function normalizeSkinAccessoryLook(value: unknown): SkinAccessoryLook {
  // "image"/"imagePath" son de la version anterior (una sola imagen): se tratan como capa delantera.
  const look =
    typeof value === "object" && value ? (value as Partial<SkinAccessoryLook> & { image?: unknown; imagePath?: unknown }) : {};
  const getString = (candidate: unknown) => (typeof candidate === "string" && candidate ? candidate : null);

  return {
    name: typeof look.name === "string" ? look.name : "",
    imageFront: getString(look.imageFront) ?? getString(look.image),
    imageFrontPath: getString(look.imageFrontPath) ?? getString(look.imagePath),
    imageBack: getString(look.imageBack),
    imageBackPath: getString(look.imageBackPath),
    armorBonus: Math.max(0, getFiniteNumber(look.armorBonus, 0)),
    armorPenalty: Math.max(0, getFiniteNumber(look.armorPenalty, 0)),
    speedBonus: Math.max(0, getFiniteNumber(look.speedBonus, 0)),
    speedPenalty: Math.max(0, getFiniteNumber(look.speedPenalty, 0)),
    damage: Math.max(0, getFiniteNumber(look.damage, 0)),
    isRanged: Boolean(look.isRanged),
    range: look.isRanged ? Math.max(0, getFiniteNumber(look.range, 0)) : 0,
    offsetX: clampNumber(getFiniteNumber(look.offsetX, 0), -100, 100),
    offsetY: clampNumber(getFiniteNumber(look.offsetY, 0), -100, 100),
    scale: clampNumber(getFiniteNumber(look.scale, 1), SKIN_ACCESSORY_MIN_SCALE, SKIN_ACCESSORY_MAX_SCALE),
    rotation: clampNumber(Math.round(getFiniteNumber(look.rotation, 0)), 0, 359),
  };
}

function normalizeSkinAccessoryVariant(value: unknown): SkinAccessoryVariantData {
  const variant = typeof value === "object" && value ? (value as Partial<SkinAccessoryVariantData>) : {};
  return { ...normalizeSkinAccessoryLook(variant), id: typeof variant.id === "string" ? variant.id : "" };
}

function normalizeSkinAccessory(value: unknown): SkinAccessoryData {
  const accessory = typeof value === "object" && value ? (value as Partial<SkinAccessoryData>) : {};
  const bodyParts: SkinBodyPart[] = ["head", "neck", "torso", "arms", "legs", "feet", "weapon", "shield"];

  return {
    ...normalizeSkinAccessoryLook(accessory),
    id: typeof accessory.id === "string" ? accessory.id : "",
    bodyPart: bodyParts.includes(accessory.bodyPart as SkinBodyPart) ? (accessory.bodyPart as SkinBodyPart) : "head",
    variants: Array.isArray(accessory.variants)
      ? accessory.variants.map(normalizeSkinAccessoryVariant).filter((variant) => variant.id)
      : [],
  };
}

export function loadTeamNations(userId?: string): Record<Team, TeamNationSelection> {
  return normalizeTeamNations(readJson<Partial<Record<Team, string>>>(getStorageKey(TEAM_NATIONS_KEY, userId), {}));
}

export function saveTeamNations(teamNations: Record<Team, TeamNationSelection>, userId?: string) {
  writeJson(getStorageKey(TEAM_NATIONS_KEY, userId), normalizeTeamNations(teamNations));
}

export function resetMapStorage() {
  RESET_ON_OPEN_KEYS.forEach((key) => localStorage.removeItem(key));
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

function getStorageKey(baseKey: string, userId?: string) {
  return userId ? `${baseKey}.${userId}` : baseKey;
}

function getUserLibraryDoc(userId: string) {
  return doc(db!, "users", userId, "libraries", "default");
}

function getUserBattleDoc(userId: string, battleId: string) {
  return doc(db!, "users", userId, "battles", battleId);
}

function normalizeUserLibrary(value: unknown): UserLibraryData {
  const library = typeof value === "object" && value ? (value as Partial<UserLibraryData>) : {};

  return {
    tokens: Array.isArray(library.tokens) ? library.tokens.map(normalizeToken) : [],
    savedUnits: Array.isArray(library.savedUnits) ? library.savedUnits.map(normalizeUnit) : [],
    nations: Array.isArray(library.nations) ? library.nations.map(normalizeNation) : [],
  };
}

async function prepareUserLibraryForCloud(userId: string, library: UserLibraryData): Promise<UserLibraryData> {
  const normalizedLibrary = normalizeUserLibrary(library);

  return {
    ...normalizedLibrary,
    nations: await Promise.all(
      normalizedLibrary.nations.map(async (nation) => ({
        ...nation,
        icon: null,
        iconPath: await prepareImagePath(
          nation.icon ?? null,
          nation.iconPath ?? null,
          `users/${userId}/library/nations/${nation.id}.webp`,
        ),
        eras: await Promise.all(
          nation.eras.map(async (era) => ({
            ...era,
            flag: null,
            flagPath: await prepareImagePath(
              era.flag,
              era.flagPath ?? null,
              `users/${userId}/library/nations/${nation.id}/eras/${era.id}.webp`,
            ),
          })),
        ),
      })),
    ),
  };
}

async function resolveUserLibraryImages(userId: string, library: UserLibraryData): Promise<UserLibraryData> {
  return {
    ...library,
    nations: await Promise.all(library.nations.map((nation) => resolveNationImage(userId, nation))),
  };
}

async function resolveNationImage(_userId: string, nation: NationData): Promise<NationData> {
  if (!cloudStorage) return nation;
  const storage = cloudStorage;

  const resolvedEras = await Promise.all(
    nation.eras.map(async (era) => {
      if (!era.flagPath) return era;

      try {
        return {
          ...era,
          flag: await getDownloadURL(ref(storage, era.flagPath)),
        };
      } catch {
        return { ...era, flag: null };
      }
    }),
  );

  if (!nation.iconPath) return { ...nation, eras: resolvedEras };

  try {
    return {
      ...nation,
      icon: await getDownloadURL(ref(storage, nation.iconPath)),
      eras: resolvedEras,
    };
  } catch {
    return { ...nation, icon: null, eras: resolvedEras };
  }
}

async function prepareBattleForCloud(userId: string, battle: BattleData): Promise<BattleData> {
  const normalizedBattle = normalizeBattleData(battle);
  const shouldStoreBackground = normalizedBattle.backgroundImageMode === "custom";

  return {
    ...normalizedBattle,
    backgroundImage: null,
    backgroundImagePath: shouldStoreBackground
      ? await prepareImagePath(
          normalizedBattle.backgroundImage,
          normalizedBattle.backgroundImagePath,
          `users/${userId}/battles/${normalizedBattle.id}/background.webp`,
        )
      : null,
  };
}

async function resolveBattleImages(_userId: string, battle: BattleData): Promise<BattleData> {
  if (!battle.backgroundImagePath || !cloudStorage) return battle;

  try {
    return {
      ...battle,
      backgroundImage: await getDownloadURL(ref(cloudStorage, battle.backgroundImagePath)),
    };
  } catch {
    return { ...battle, backgroundImage: null };
  }
}

type StoredBattleData = {
  title?: unknown;
  stateJson?: unknown;
  backgroundImagePath?: unknown;
  updatedAt?: unknown;
};

type StoredSavedUnit = SavedUnitData &
  Partial<
    Pick<
      UnitData,
      | "team"
      | "layer"
      | "originCellX"
      | "originCellY"
      | "morale"
      | "initialTokenCount"
      | "appliedMoraleLossThresholds"
      | "moraleRouted"
      | "maxStamina"
      | "currentStamina"
      | "maxAmmo"
      | "currentAmmo"
    >
  >;

function normalizeUnit(unit: StoredSavedUnit): SavedUnitData {
  return {
    id: typeof unit.id === "string" && unit.id ? unit.id : crypto.randomUUID(),
    sizeX: getFiniteNumber(unit.sizeX, 1),
    sizeY: getFiniteNumber(unit.sizeY, 1),
    tokens: Array.isArray(unit.tokens) ? unit.tokens.map(normalizeToken) : [],
  };
}

function normalizeToken(token: Partial<TokenData>): TokenData {
  const baseArmor = getFiniteNumber(token.baseArmor, 0);
  const currentArmor = getFiniteNumber(token.currentArmor, baseArmor);
  const defaultBaseArmorDurability = baseArmor > 0 ? 1 : 0;
  const baseArmorDurability = getFiniteNumber(token.baseArmorDurability, defaultBaseArmorDurability);
  return {
    id: typeof token.id === "string" && token.id ? token.id : crypto.randomUUID(),
    nameToken: typeof token.nameToken === "string" ? token.nameToken : "Token",
    baseLife: getFiniteNumber(token.baseLife, 1),
    currentLife: getFiniteNumber(token.currentLife, getFiniteNumber(token.baseLife, 1)),
    baseArmor,
    currentArmor: baseArmorDurability > 0 ? currentArmor : 0,
    baseArmorDurability,
    damage: getFiniteNumber(token.damage, 0),
    useDice: Boolean(token.useDice),
    diceCount: getFiniteNumber(token.diceCount, 0),
    diceFaces: getFiniteNumber(token.diceFaces, 0),
    aim: getFiniteNumber(token.aim, 0),
    accuracy: clampNumber(getFiniteNumber(token.accuracy, 100), 0, 100),
    typeToken: token.typeToken === "ESPADACHIN" ? "ESPADACHIN" : "ARQUERO",
    nationId: typeof token.nationId === "string" ? token.nationId : null,
    nationEraId: typeof token.nationEraId === "string" ? token.nationEraId : null,
    skinId: typeof token.skinId === "string" ? token.skinId : null,
    speed: Math.max(0, getFiniteNumber(token.speed, 0)),
    skinModifiers: normalizeTokenSkinModifiers(token.skinModifiers),
    isEditedInUnit: Boolean(token.isEditedInUnit),
  };
}

function normalizeTokenSkinModifiers(value: unknown): TokenData["skinModifiers"] {
  if (typeof value !== "object" || !value) return null;
  const modifiers = value as Partial<NonNullable<TokenData["skinModifiers"]>>;
  return {
    baseArmor: getFiniteNumber(modifiers.baseArmor, 0),
    currentArmor: getFiniteNumber(modifiers.currentArmor, 0),
    damage: getFiniteNumber(modifiers.damage, 0),
    aim: getFiniteNumber(modifiers.aim, 0),
    speed: getFiniteNumber(modifiers.speed, 0),
  };
}

function normalizeBoardUnit(unit: StoredSavedUnit): UnitData {
  const normalizedUnit = normalizeUnit(unit);
  const maxStamina = Math.max(1, getFiniteNumber(unit.maxStamina, DEFAULT_UNIT_STAMINA));
  const maxAmmo = Math.max(0, getFiniteNumber(unit.maxAmmo, getBaseAmmoForTokens(normalizedUnit.tokens)));

  return {
    ...normalizedUnit,
    team: unit.team === "green" ? "green" : "blue",
    layer: getFiniteNumber(unit.layer, 0),
    originCellX: getFiniteNumber(unit.originCellX, 0),
    originCellY: getFiniteNumber(unit.originCellY, 0),
    morale: clampNumber(getFiniteNumber(unit.morale, 100), 0, 100),
    initialTokenCount: Math.max(1, getFiniteNumber(unit.initialTokenCount, normalizedUnit.tokens.length)),
    appliedMoraleLossThresholds: normalizeNumberArray(unit.appliedMoraleLossThresholds),
    moraleRouted: Boolean(unit.moraleRouted),
    maxStamina,
    currentStamina: clampNumber(getFiniteNumber(unit.currentStamina, maxStamina), 0, maxStamina),
    maxAmmo,
    currentAmmo: clampNumber(getFiniteNumber(unit.currentAmmo, maxAmmo), 0, maxAmmo),
  };
}

function normalizeLegacyNation(nation: NationData) {
  return {
    id: typeof nation.id === "string" && nation.id ? nation.id : crypto.randomUUID(),
    name: typeof nation.name === "string" ? nation.name : "Nación",
    icon: typeof nation.icon === "string" ? nation.icon : null,
    iconPath: typeof nation.iconPath === "string" ? nation.iconPath : null,
  };
}

function normalizeLegacyTeamNations(teamNations: Partial<Record<Team, string>>): Record<Team, string> {
  return {
    blue: typeof teamNations.blue === "string" ? teamNations.blue : "",
    green: typeof teamNations.green === "string" ? teamNations.green : "",
  };
}

function normalizeNation(nation: NationData): NationData {
  const legacyIcon = typeof nation.icon === "string" ? nation.icon : null;
  const legacyIconPath = typeof nation.iconPath === "string" ? nation.iconPath : null;
  const eras = Array.isArray(nation.eras)
    ? nation.eras.map(normalizeNationEra)
    : legacyIcon || legacyIconPath
      ? [{ id: crypto.randomUUID(), year: "Actual", flag: legacyIcon, flagPath: legacyIconPath }]
      : [];

  return {
    id: typeof nation.id === "string" && nation.id ? nation.id : crypto.randomUUID(),
    name: typeof nation.name === "string" ? nation.name : "Nación",
    eras,
    icon: legacyIcon,
    iconPath: legacyIconPath,
  };
}

function normalizeNationEra(era: NationEraData): NationEraData {
  return {
    id: typeof era.id === "string" && era.id ? era.id : crypto.randomUUID(),
    year: typeof era.year === "string" && era.year.trim() ? era.year.trim() : "Actual",
    flag: typeof era.flag === "string" ? era.flag : null,
    flagPath: typeof era.flagPath === "string" ? era.flagPath : null,
  };
}

function normalizeTeamNations(
  teamNations: Partial<Record<Team, string | Partial<TeamNationSelection>>>,
): Record<Team, TeamNationSelection> {
  return {
    blue: normalizeTeamNationSelection(teamNations.blue),
    green: normalizeTeamNationSelection(teamNations.green),
  };
}

function normalizeTeamNationSelection(value: string | Partial<TeamNationSelection> | undefined): TeamNationSelection {
  if (typeof value === "string") return { nationId: value, eraId: "" };
  if (typeof value !== "object" || !value) return { ...emptyTeamNationSelection };

  return {
    nationId: typeof value.nationId === "string" ? value.nationId : "",
    eraId: typeof value.eraId === "string" ? value.eraId : "",
  };
}

function normalizeBattleData(value: unknown): BattleData {
  const battle = typeof value === "object" && value ? (value as Partial<BattleData>) : {};

  return {
    id: typeof battle.id === "string" && battle.id ? battle.id : crypto.randomUUID(),
    title: typeof battle.title === "string" && battle.title ? battle.title : "Batalla sin nombre",
    grid: normalizeGrid(battle.grid),
    backgroundImage: typeof battle.backgroundImage === "string" ? battle.backgroundImage : null,
    backgroundImagePath: typeof battle.backgroundImagePath === "string" ? battle.backgroundImagePath : null,
    backgroundImageMode: normalizeBattleBackgroundMode(battle),
    boardUnits: Array.isArray(battle.boardUnits) ? battle.boardUnits.map(normalizeBoardUnit) : [],
    teamNations: normalizeTeamNations(battle.teamNations ?? {}),
    currentTeam: battle.currentTeam === "green" ? "green" : "blue",
    battleTurnTeam: battle.battleTurnTeam === "green" ? "green" : "blue",
    battlePhase: battle.battlePhase === "attack" ? "attack" : "movement",
    isBattleStarted: Boolean(battle.isBattleStarted),
    currentLayer: getFiniteNumber(battle.currentLayer, 0),
    revealedCellsByTeam: normalizeRevealedCells(battle.revealedCellsByTeam),
    movedUnitIds: Array.isArray(battle.movedUnitIds) ? battle.movedUnitIds.filter(isString) : [],
    attackedUnitIds: Array.isArray(battle.attackedUnitIds) ? battle.attackedUnitIds.filter(isString) : [],
    victoryState: normalizeVictoryState(battle.victoryState),
    selectedUnitId: typeof battle.selectedUnitId === "string" ? battle.selectedUnitId : null,
    movingUnitId: typeof battle.movingUnitId === "string" ? battle.movingUnitId : null,
    attackingUnitId: typeof battle.attackingUnitId === "string" ? battle.attackingUnitId : null,
    attackTargetUnitId: typeof battle.attackTargetUnitId === "string" ? battle.attackTargetUnitId : null,
    movementPath: normalizePoints(battle.movementPath),
    pendingMovementRoutes: normalizePendingMovementRoutes(battle.pendingMovementRoutes),
    pendingAttackTargets: normalizePendingAttackTargets(battle.pendingAttackTargets),
    battleInitialTeamTokenCounts: normalizeTeamTokenCounts(battle.battleInitialTeamTokenCounts),
    appliedTeamMoraleLossThresholds: normalizeTeamThresholds(battle.appliedTeamMoraleLossThresholds),
  };
}

function normalizeTeamTokenCounts(value: unknown): Record<Team, number> {
  const counts = typeof value === "object" && value ? (value as Partial<Record<Team, unknown>>) : {};

  return {
    blue: getFiniteNumber(counts.blue, 0),
    green: getFiniteNumber(counts.green, 0),
  };
}

function normalizeTeamThresholds(value: unknown): Record<Team, number[]> {
  const thresholds = typeof value === "object" && value ? (value as Partial<Record<Team, unknown>>) : {};

  return {
    blue: normalizeNumberArray(thresholds.blue),
    green: normalizeNumberArray(thresholds.green),
  };
}

function normalizeNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];

  return value.filter((item): item is number => typeof item === "number" && Number.isFinite(item));
}

function normalizePendingAttackTargets(value: unknown): BattlePendingAttackTarget[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((attack) => {
      const pendingAttack = typeof attack === "object" && attack ? (attack as Partial<BattlePendingAttackTarget>) : {};
      return {
        attackerId: typeof pendingAttack.attackerId === "string" ? pendingAttack.attackerId : "",
        targetId: typeof pendingAttack.targetId === "string" ? pendingAttack.targetId : "",
      };
    })
    .filter((attack) => attack.attackerId && attack.targetId);
}

function normalizeBattleBackgroundMode(battle: Partial<BattleData>): BattleBackgroundImageMode {
  if (
    battle.backgroundImageMode === "default" ||
    battle.backgroundImageMode === "custom" ||
    battle.backgroundImageMode === "none"
  ) {
    return battle.backgroundImageMode;
  }

  return typeof battle.backgroundImage === "string" || typeof battle.backgroundImagePath === "string" ? "custom" : "default";
}

function parseBattleState(stateJson: unknown): Partial<BattleData> {
  if (typeof stateJson !== "string") return {};

  try {
    const parsed = JSON.parse(stateJson);
    return typeof parsed === "object" && parsed ? (parsed as Partial<BattleData>) : {};
  } catch {
    return {};
  }
}

function normalizeGrid(grid: unknown): GridState {
  const candidate = typeof grid === "object" && grid ? (grid as Partial<GridState>) : {};
  const width = Math.max(1, Math.trunc(getFiniteNumber(candidate.width, 30)));
  const height = Math.max(1, Math.trunc(getFiniteNumber(candidate.height, 45)));

  return {
    width,
    height,
    cells: Array.from({ length: width }, (_, x) =>
      Array.from({ length: height }, (_, y) => ({
        height: getStoredCellHeight(candidate.cells, x, y),
      })),
    ),
  };
}

function getStoredCellHeight(cells: GridState["cells"] | undefined, x: number, y: number) {
  const value = Array.isArray(cells) ? cells[x]?.[y]?.height : undefined;
  return getFiniteNumber(value, 0);
}

function getFiniteNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalizeRevealedCells(value: unknown): Record<Team, string[]> {
  const cells = typeof value === "object" && value ? (value as Partial<Record<Team, unknown>>) : {};

  return {
    blue: Array.isArray(cells.blue) ? cells.blue.filter(isString) : [],
    green: Array.isArray(cells.green) ? cells.green.filter(isString) : [],
  };
}

function normalizeVictoryState(value: unknown): BattleVictoryData | null {
  const victory = typeof value === "object" && value ? (value as Partial<BattleVictoryData>) : null;
  if (!victory) return null;

  return {
    winnerTeam: victory.winnerTeam === "green" ? "green" : "blue",
    defeatedTeam: victory.defeatedTeam === "green" ? "green" : "blue",
    reason: victory.reason === "surrender" ? "surrender" : "elimination",
  };
}

function normalizePendingMovementRoutes(value: unknown): BattlePendingMovementRoute[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((route) => {
      const pendingRoute = typeof route === "object" && route ? (route as Partial<BattlePendingMovementRoute>) : {};
      return {
        unitId: typeof pendingRoute.unitId === "string" ? pendingRoute.unitId : "",
        points: normalizePoints(pendingRoute.points),
      };
    })
    .filter((route) => route.unitId && route.points.length > 0);
}

function normalizePoints(value: unknown): Point[] {
  if (!Array.isArray(value)) return [];

  return value.map(normalizePoint).filter((point): point is Point => point !== null);
}

function normalizePoint(value: unknown): Point | null {
  const point = typeof value === "object" && value ? (value as Partial<Point>) : {};
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;

  return {
    x: getFiniteNumber(point.x, 0),
    y: getFiniteNumber(point.y, 0),
  };
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

async function prepareImagePath(source: string | null, currentPath: string | null | undefined, destinationPath: string) {
  if (!source) return null;
  if (currentPath && !source.startsWith("data:") && !source.startsWith("blob:")) return currentPath;
  if (!cloudStorage) throw new Error("Firebase Storage no esta configurado.");

  const blob = await compressImageSource(source);
  await uploadBytes(ref(cloudStorage, destinationPath), blob, { contentType: blob.type });

  return destinationPath;
}

async function compressImageSource(source: string): Promise<Blob> {
  const image = await loadImage(source);
  const maxSize = 1600;
  const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");

  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(image, 0, 0, width, height);

  try {
    return await canvasToBlob(canvas, "image/webp", 0.72);
  } catch {
    return canvasToBlob(canvas, "image/jpeg", 0.78);
  }
}

function loadImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("No se pudo cargar la imagen para comprimirla."));
    image.src = source;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("No se pudo comprimir la imagen."));
      },
      type,
      quality,
    );
  });
}

function formatFirestoreDate(value: unknown) {
  const date =
    typeof value === "object" && value && "toDate" in value && typeof value.toDate === "function"
      ? value.toDate()
      : null;

  return date instanceof Date ? date.toLocaleString() : "";
}
