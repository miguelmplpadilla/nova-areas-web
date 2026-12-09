export type TokenType = "ARQUERO" | "ESPADACHIN";

export type Mode = "select" | "height" | "tokens" | "units" | "ruler";

export type Team = "blue" | "green";

export type BattlePhase = "movement" | "attack";

export interface TokenData {
  id: string;
  nameToken: string;
  baseLife: number;
  currentLife: number;
  baseArmor: number;
  currentArmor: number;
  baseArmorDurability: number;
  damage: number;
  useDice: boolean;
  diceCount: number;
  diceFaces: number;
  aim: number;
  accuracy: number;
  typeToken: TokenType;
  nationId: string | null;
  nationEraId: string | null;
  skinId: string | null;
  // Velocidad final (base + skin). Todavia no la usa ninguna mecanica de la batalla.
  speed: number;
  // Lo que la skin sumo/resto al guardar el token; restandolo se recuperan los valores base del formulario.
  skinModifiers: TokenSkinModifiers | null;
  isEditedInUnit: boolean;
}

export interface TokenSkinModifiers {
  baseArmor: number;
  currentArmor: number;
  // Con dados no se mete en `damage`: se suma a cada tirada.
  damage: number;
  speed: number;
  // Alcance que suman las armas a distancia de la skin.
  aim: number;
}

// Totales de una skin que se aplican a un token.
export interface SkinStatTotals {
  totalArmorBonus: number;
  totalArmorPenalty: number;
  totalSpeedBonus: number;
  totalSpeedPenalty: number;
  totalDamage: number;
  totalRange: number;
}

export interface SavedUnitData {
  id: string;
  sizeX: number;
  sizeY: number;
  tokens: TokenData[];
}

export interface UnitData extends SavedUnitData {
  team: Team;
  layer: number;
  originCellX: number;
  originCellY: number;
  morale: number;
  initialTokenCount: number;
  appliedMoraleLossThresholds: number[];
  moraleRouted: boolean;
  maxStamina: number;
  currentStamina: number;
  maxAmmo: number;
  currentAmmo: number;
}

export interface NationData {
  id: string;
  name: string;
  eras: NationEraData[];
  icon?: string | null;
  iconPath?: string | null;
}

export interface NationEraData {
  id: string;
  year: string;
  flag: string | null;
  flagPath?: string | null;
}

export type TeamNationSelection = {
  nationId: string;
  eraId: string;
};

export interface GridCell {
  height: number;
}

export interface GridState {
  width: number;
  height: number;
  cells: GridCell[][];
}

export interface Point {
  x: number;
  y: number;
}

export interface TokenFormData {
  nameToken: string;
  baseLife: string;
  currentLife: string;
  baseArmor: string;
  currentArmor: string;
  baseArmorDurability: string;
  damage: string;
  useDice: string;
  diceCount: string;
  diceFaces: string;
  speed: string;
  aim: string;
  accuracy: string;
  typeToken: TokenType;
  nationId: string;
  nationEraId: string;
  skinId: string;
}
