import type { GridState, Point, SavedUnitData, SkinStatTotals, Team, TokenData, TokenFormData, UnitData } from "./types";

export const MAX_LAYERS = 10;
export const MAX_UNIT_BLOCKS = 4;
export const TOKENS_PER_BLOCK = 2;
export const MAX_BLOCK_HEIGHT = 4;
export const DEFAULT_UNIT_STAMINA = 10;
export const AMMO_PER_RANGED_TOKEN = 5;

export function createId() {
  return crypto.randomUUID();
}

export function createGrid(width = 30, height = 45): GridState {
  return {
    width,
    height,
    cells: Array.from({ length: width }, () =>
      Array.from({ length: height }, () => ({ height: 0 })),
    ),
  };
}

export function resizeGrid(previous: GridState, width: number, height: number): GridState {
  const next = createGrid(width, height);

  for (let x = 0; x < Math.min(previous.width, width); x += 1) {
    for (let y = 0; y < Math.min(previous.height, height); y += 1) {
      next.cells[x][y] = previous.cells[x][y];
    }
  }

  return next;
}

export function cloneToken(token: TokenData): TokenData {
  return { ...token };
}

export function rollDice(count: number, faces: number): number {
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    total += Math.floor(Math.random() * faces) + 1;
  }
  return total;
}

// Daño de la skin que se suma a cada tirada de dados (sin dados ya esta incluido en `damage`).
export function getTokenDiceBonus(token: TokenData): number {
  return token.useDice ? token.skinModifiers?.damage ?? 0 : 0;
}

export function getTokenDamageValue(token: TokenData): number {
  if (token.useDice) {
    return token.diceCount * ((token.diceFaces + 1) / 2) + getTokenDiceBonus(token);
  }
  return token.damage;
}

// Valor base y lo que suma/resta la skin aparte. Ej: total 29 con +9 -> "20+9"; total 3 con -1 -> "4-1".
export function formatWithSkin(total: number, skinDelta: number | undefined): string {
  const delta = skinDelta ?? 0;
  if (!delta) return String(total);
  return `${total - delta}${delta > 0 ? "+" : "-"}${Math.abs(delta)}`;
}

export function formatTokenDamage(token: TokenData): string {
  if (token.useDice) {
    const bonus = getTokenDiceBonus(token);
    return `${token.diceCount}d${token.diceFaces}${bonus ? `+${bonus}` : ""}`;
  }
  return formatWithSkin(token.damage, token.skinModifiers?.damage);
}

/**
 * Valores finales del token al aplicar los totales de una skin sobre los valores base del formulario.
 * Nunca bajan de 0; los modificadores devueltos son lo que realmente se sumo/resto.
 */
export function applySkinToBaseStats(
  base: { baseArmor: number; currentArmor: number; damage: number; speed: number; aim: number; useDice: boolean },
  skin: SkinStatTotals | null,
) {
  const armor = skin ? skin.totalArmorBonus - skin.totalArmorPenalty : 0;
  const speed = skin ? skin.totalSpeedBonus - skin.totalSpeedPenalty : 0;
  const damage = skin ? skin.totalDamage : 0;
  const range = skin ? skin.totalRange : 0;
  const final = {
    baseArmor: Math.max(0, base.baseArmor + armor),
    currentArmor: Math.max(0, base.currentArmor + armor),
    damage: base.useDice ? base.damage : Math.max(0, base.damage + damage),
    speed: Math.max(0, base.speed + speed),
    // El formulario no deja pasar de 100 de alcance; con la skin tampoco.
    aim: Math.min(100, Math.max(0, base.aim + range)),
  };
  const skinModifiers = skin
    ? {
        baseArmor: final.baseArmor - base.baseArmor,
        currentArmor: final.currentArmor - base.currentArmor,
        damage: base.useDice ? damage : final.damage - base.damage,
        speed: final.speed - base.speed,
        aim: final.aim - base.aim,
      }
    : null;
  return { ...final, skinModifiers };
}

export function createTokenFromForm(form: TokenFormData, skin: SkinStatTotals | null = null): TokenData | null {
  const baseLife = parseNumber(form.baseLife);
  const currentLife = parseNumber(form.currentLife || form.baseLife);
  const baseArmor = parseNumber(form.baseArmor);
  const currentArmor = parseNumber(form.currentArmor || form.baseArmor);
  const baseArmorDurability = parseNumber(form.baseArmorDurability);
  const useDice = form.useDice === "true";
  const diceCount = parseNumber(form.diceCount) ?? 0;
  const diceFaces = parseNumber(form.diceFaces) ?? 0;
  const damage = parseNumber(form.damage);
  const speed = form.speed.trim() ? parseNumber(form.speed) : 0;
  const aim = parseNumber(form.aim);
  const accuracy = parseNumber(form.accuracy);

  if (
    !form.nameToken.trim() ||
    baseLife === null ||
    currentLife === null ||
    baseArmor === null ||
    currentArmor === null ||
    baseArmorDurability === null ||
    speed === null ||
    speed < 0 ||
    aim === null ||
    accuracy === null ||
    baseLife < 0 ||
    currentLife < 0 ||
    baseArmor < 0 ||
    currentArmor < 0 ||
    baseArmorDurability < 0 ||

    aim < 0 ||
    aim > 100 ||
    accuracy < 0 ||
    accuracy > 100
  ) {
    return null;
  }

  if (useDice) {
    if (diceCount < 1 || diceFaces < 2) return null;
  } else {
    if (damage === null || damage < 0) return null;
  }

  const withSkin = applySkinToBaseStats(
    { baseArmor, currentArmor, damage: damage ?? 0, speed, aim, useDice },
    form.skinId ? skin : null,
  );

  return {
    id: createId(),
    nameToken: form.nameToken.trim(),
    baseLife,
    currentLife,
    baseArmor: withSkin.baseArmor,
    currentArmor: withSkin.currentArmor,
    baseArmorDurability,
    damage: withSkin.damage,
    speed: withSkin.speed,
    skinModifiers: withSkin.skinModifiers,
    useDice,
    diceCount,
    diceFaces,
    aim: withSkin.aim,
    accuracy,
    typeToken: form.typeToken,
    nationId: form.nationId || undefined,
    nationEraId: form.nationEraId || undefined,
    skinId: form.skinId || null,
    isEditedInUnit: false,
  };
}

// El formulario siempre muestra los valores base (sin la skin), para que al volver a guardar no se sume dos veces.
export function tokenToForm(token: TokenData): TokenFormData {
  const modifiers = token.skinModifiers;
  const baseArmor = Math.max(0, token.baseArmor - (modifiers?.baseArmor ?? 0));
  return {
    nameToken: token.nameToken,
    baseLife: String(token.baseLife),
    currentLife: String(token.currentLife),
    baseArmor: String(baseArmor),
    currentArmor: String(Math.max(0, token.currentArmor - (modifiers?.currentArmor ?? 0))),
    baseArmorDurability: String(token.baseArmorDurability ?? (baseArmor > 0 ? 1 : 0)),
    damage: String(token.useDice ? token.damage : Math.max(0, token.damage - (modifiers?.damage ?? 0))),
    speed: String(Math.max(0, (token.speed ?? 0) - (modifiers?.speed ?? 0))),
    useDice: String(token.useDice ?? false),
    diceCount: String(token.diceCount ?? 0),
    diceFaces: String(token.diceFaces ?? 0),
    aim: String(Math.max(0, token.aim - (modifiers?.aim ?? 0))),
    accuracy: String(token.accuracy),
    typeToken: token.typeToken,
    nationId: token.nationId ?? "",
    nationEraId: token.nationEraId ?? "",
    skinId: token.skinId ?? "",
  };
}

export function applyFormToToken(token: TokenData, form: TokenFormData, skin: SkinStatTotals | null = null): TokenData | null {
  const parsed = createTokenFromForm(form, skin);
  if (!parsed) return null;

  return {
    ...parsed,
    id: token.id,
    isEditedInUnit: token.isEditedInUnit,
  };
}

export function maxTokensForUnit(unit: Pick<UnitData, "sizeX" | "sizeY">) {
  return Math.max(1, unit.sizeX * unit.sizeY) * TOKENS_PER_BLOCK;
}

export function getUnitCells(unit: Pick<UnitData, "originCellX" | "originCellY" | "sizeX" | "sizeY">): Point[] {
  const cells: Point[] = [];

  for (let x = 0; x < unit.sizeX; x += 1) {
    for (let y = 0; y < unit.sizeY; y += 1) {
      cells.push({ x: unit.originCellX + x, y: unit.originCellY + y });
    }
  }

  return cells;
}

export function findUnitAt(units: UnitData[], cell: Point, layer: number): UnitData | undefined {
  return units.find(
    (unit) =>
      unit.layer === layer &&
      getUnitCells(unit).some((unitCell) => unitCell.x === cell.x && unitCell.y === cell.y),
  );
}

export function canPlaceUnit(
  unit: Pick<UnitData, "id" | "layer" | "originCellX" | "originCellY" | "sizeX" | "sizeY">,
  grid: GridState,
  units: UnitData[],
  ignoredUnitId?: string,
) {
  if (unit.sizeX < 1 || unit.sizeY < 1 || unit.sizeX * unit.sizeY > MAX_UNIT_BLOCKS) return false;

  return getUnitCells(unit).every((cell) => {
    if (cell.x < 0 || cell.y < 0 || cell.x >= grid.width || cell.y >= grid.height) return false;
    if (grid.cells[cell.x][cell.y].height > 1) return false;

    const occupied = findUnitAt(units, cell, unit.layer);
    return !occupied || occupied.id === ignoredUnitId;
  });
}

export function createUnitFromToken(token: TokenData, cell: Point, layer: number, team: Team): UnitData {
  const maxAmmo = getBaseAmmoForTokens([token]);

  return {
    id: createId(),
    team,
    layer,
    originCellX: cell.x,
    originCellY: cell.y,
    sizeX: 1,
    sizeY: 1,
    tokens: [cloneToken(token)],
    morale: 100,
    initialTokenCount: 1,
    appliedMoraleLossThresholds: [],
    moraleRouted: false,
    maxStamina: DEFAULT_UNIT_STAMINA,
    currentStamina: DEFAULT_UNIT_STAMINA,
    maxAmmo,
    currentAmmo: maxAmmo,
  };
}

export function cloneUnitForBoard(unit: SavedUnitData, cell: Point, layer: number, team: Team): UnitData {
  const maxAmmo = getBaseAmmoForTokens(unit.tokens);

  return {
    ...unit,
    id: createId(),
    team,
    layer,
    originCellX: cell.x,
    originCellY: cell.y,
    tokens: unit.tokens.map(cloneToken),
    morale: 100,
    initialTokenCount: unit.tokens.length,
    appliedMoraleLossThresholds: [],
    moraleRouted: false,
    maxStamina: DEFAULT_UNIT_STAMINA,
    currentStamina: DEFAULT_UNIT_STAMINA,
    maxAmmo,
    currentAmmo: maxAmmo,
  };
}

export function getBaseAmmoForTokens(tokens: TokenData[]) {
  return tokens.filter((token) => token.typeToken === "ARQUERO").length * AMMO_PER_RANGED_TOKEN;
}

export function summarizeTokens(tokens: TokenData[], typeFilter: "TODOS" | TokenData["typeToken"]) {
  const visibleTokens = typeFilter === "TODOS" ? tokens : tokens.filter((token) => token.typeToken === typeFilter);

  return visibleTokens.reduce(
    (total, token) => {
      const effectiveDamage = getTokenDamageValue(token);
      return {
        life: total.life + token.currentLife,
        armor: total.armor + token.currentArmor,
        damage: total.damage + effectiveDamage,
        aim: total.aim + token.aim,
        rangedDamage: total.rangedDamage + (token.typeToken === "ARQUERO" ? effectiveDamage : 0),
        meleeDamage: total.meleeDamage + (token.typeToken === "ESPADACHIN" ? effectiveDamage : 0),
        rangedAim: total.rangedAim + (token.typeToken === "ARQUERO" ? token.aim : 0),
        meleeAim: total.meleeAim + (token.typeToken === "ESPADACHIN" ? token.aim : 0),
        count: total.count + 1,
      };
    },
    { life: 0, armor: 0, damage: 0, aim: 0, rangedDamage: 0, meleeDamage: 0, rangedAim: 0, meleeAim: 0, count: 0 },
  );
}

export function distanceInCells(start: Point, end: Point) {
  return Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
}

function parseNumber(value: string) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}
