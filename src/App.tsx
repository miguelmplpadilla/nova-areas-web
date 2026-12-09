import { ChangeEvent, DragEvent, type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { signOut, type User } from "firebase/auth";
import {
  MAX_BLOCK_HEIGHT,
  DEFAULT_UNIT_STAMINA,
  MAX_LAYERS,
  MAX_UNIT_BLOCKS,
  applyFormToToken,
  canPlaceUnit,
  cloneToken,
  cloneUnitForBoard,
  createGrid,
  createId,
  createTokenFromForm,
  createUnitFromToken,
  distanceInCells,
  findUnitAt,
  getBaseAmmoForTokens,
  getUnitCells,
  maxTokensForUnit,
  resizeGrid,
  summarizeTokens,
  tokenToForm,
  rollDice,
  getTokenDamageValue,
  getTokenDiceBonus,
  formatTokenDamage,
  formatWithSkin,
  applySkinToBaseStats,
} from "./gameLogic";
import {
  listSavedSkins,
  listSkinAccessories,
  loadNations,
  loadSavedUnits,
  loadTeamNations,
  loadTokens,
  loadUserLibrary,
  listUserBattles,
  loadUserBattle,
  resetMapStorage,
  saveNations,
  saveSavedUnits,
  saveTeamNations,
  saveTokens,
  saveUserBattle,
  saveUserLibrary,
  type BattleBackgroundImageMode,
  type BattleData,
  type BattleSummary,
  type SavedSkinData,
  type SkinAccessoryData,
  type UserLibraryData,
} from "./storage";
import { auth } from "./firebase";
import { appText, getInitialLanguage, translateLiteral, translateStatus, usePersistentLanguage, type Language } from "./i18n";
import type {
  BattlePhase,
  GridState,
  Mode,
  NationData,
  NationEraData,
  Point,
  SavedUnitData,
  Team,
  TeamNationSelection,
  TokenData,
  TokenFormData,
  TokenType,
  UnitData,
} from "./types";
import defaultBackgroundImage from "./Images/DefaultBackgorund.jpg";
import { SkinCreator } from "./SkinCreator";
import { formatSkinStats, getLiveSkinStats, resolveSkinLooks, SkinPreview } from "./SkinPreview";

const emptyTokenForm: TokenFormData = {
  nameToken: "",
  baseLife: "",
  currentLife: "",
  baseArmor: "",
  currentArmor: "",
  baseArmorDurability: "",
  damage: "",
  useDice: "false",
  diceCount: "",
  diceFaces: "",
  speed: "",
  aim: "",
  accuracy: "100",
  typeToken: "ARQUERO",
  nationId: "",
  nationEraId: "",
  skinId: "",
};

const tokenTypes: TokenType[] = ["ARQUERO", "ESPADACHIN"];
const teams: Team[] = ["blue", "green"];

const randomTokenNames = [
  "Guerrero", "Centinela", "Vigía", "Cazador", "Paladín", "Explorador",
  "Berserker", "Legionario", "Cruzado", "Mercenario", "Gladiador", "Samurái",
  "Dragón", "Fénix", "Halcón", "Lobo", "Serpiente", "Cuervo",
];

function randomTokenForm(): TokenFormData {
  const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
  const rand = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
  const useDice = Math.random() > 0.5;
  return {
    nameToken: `${pick(randomTokenNames)} ${rand(1, 999)}`,
    baseLife: String(rand(50, 300)),
    currentLife: "",
    baseArmor: String(rand(0, 50)),
    currentArmor: "",
    baseArmorDurability: String(rand(1, 20)),
    damage: useDice ? "" : String(rand(5, 60)),
    useDice: useDice ? "true" : "false",
    diceCount: useDice ? String(rand(1, 4)) : "",
    diceFaces: useDice ? String(pick([4, 6, 8, 10, 12, 20])) : "",
    speed: String(rand(1, 10)),
    aim: String(rand(1, 80)),
    accuracy: String(rand(30, 100)),
    typeToken: pick(tokenTypes),
    nationId: "",
    nationEraId: "",
    skinId: "",
  };
}
const CELL_SIZE = 44;
const METERS_PER_CELL = 1;
const MIN_GRID_SIZE = 10;
const MAX_GRID_SIZE = 100;
const GRID_OVERSCAN_CELLS = 4;
const MIN_HEIGHT_VALUE = -1;
const MAX_HEIGHT_VALUE = 9;
const MAX_BRUSH_SIZE = 9;
const UNIT_VISION_RADIUS = 3;
const ATTACK_EFFECT_DURATION_MS = 900;
const MOVEMENT_ANIMATION_MS_PER_CELL = 130;
const MIN_MOVEMENT_ANIMATION_MS = 90;
const UNIT_MORALE_LOSS_RULES = [
  { threshold: 25, penalty: 10 },
  { threshold: 50, penalty: 20 },
  { threshold: 75, penalty: 70 },
] as const;
const TEAM_MORALE_LOSS_RULES = [
  { threshold: 25, penalty: 20 },
  { threshold: 50, penalty: 40 },
] as const;
const MORALE_NUMERICAL_SUPERIORITY_BONUS = 50;
const MORALE_ENEMY_DESTROYED_BONUS = 30;
const STAMINA_ATTACK_COST = 1;
const STAMINA_MOVEMENT_COST_PER_CELL = 0.5;
const STAMINA_RECOVERY_PER_REST_TURN = 1;
const STAMINA_PENALTY_THRESHOLD_PERCENT = 75;
const RANGED_OUT_OF_AMMO_MELEE_RANGE = 1;
const RANGED_OUT_OF_AMMO_DAMAGE_MULTIPLIER = 0.5;

type DragPayload =
  | { kind: "token"; tokenId: string }
  | { kind: "savedUnit"; unitId: string }
  | { kind: "boardUnit"; unitId: string };

type RightPanel = "tokens" | "units" | "nations";
type AppScreen = "home" | "game" | "skins";

type NationFormData = {
  name: string;
  icon?: string | null;
  eras: NationEraFormData[];
};

type NationEraFormData = {
  id: string;
  year: string;
  flag: string | null;
  flagPath?: string | null;
};

type EditingTokenState =
  | { token: TokenData; scope: "template" }
  | { token: TokenData; scope: "boardUnit"; unitId: string; tokenIndex: number }
  | { token: TokenData; scope: "savedUnit"; unitId: string; tokenIndex: number };

type PendingGridSize = {
  width: number;
  height: number;
};

type ResizeDragState = {
  unitId: string;
};

type MovementRouteSegment = {
  start: Point;
  end: Point;
  isValid: boolean;
  isPreview: boolean;
};

type PendingMovementRoute = {
  unitId: string;
  points: Point[];
};

type PendingAttackTarget = {
  attackerId: string;
  targetId: string;
};

type AttackResolutionResult = {
  nextBoardUnits: UnitData[];
  destroyedUnits: UnitData[];
  targetResults: AttackTargetResult[];
  defeatedTeam: Team | null;
  attackerIds: string[];
};

type AttackTargetResult = {
  targetId: string;
  targetTeam: Team;
  damage: number;
  wasDestroyed: boolean;
};

type MoraleChangeLog = {
  unitId: string;
  team: Team;
  previousMorale: number;
  nextMorale: number;
  reasons: string[];
};

type MoraleReasonLog = {
  delta: number;
  text: string;
};

type MoraleResolutionResult = {
  units: UnitData[];
  appliedTeamThresholds: Record<Team, number[]>;
  moraleChanges: MoraleChangeLog[];
};

type VictoryReason = "elimination" | "surrender";

type VictoryState = {
  winnerTeam: Team;
  defeatedTeam: Team;
  reason: VictoryReason;
};



type GroupAttackContribution = {
  unit: UnitData;
  range: "melee" | "ranged";
  damage: number;
};

type AttackParticle = {
  id: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  size: number;
  delay: number;
  duration: number;
  rotation: number;
};

type AttackParticleEffect = {
  id: string;
  kind: "dust" | "slash";
  target: Point;
  angle: number;
  radius: number;
  particles: AttackParticle[];
};

type VisibleGridRange = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

type BattleLogAction = "initial_position" | "battle_start" | "turn_start" | "movement" | "attack" | "surrender" | "victory";

type BattleLogEntry = {
  id: string;
  turn: number;
  team: Team;
  phase: BattlePhase;
  action: BattleLogAction;
  description: string;
  timestamp: number;
  snapshot: BattleSnapshot | null;
};

type BattleSnapshot = {
  boardUnits: UnitData[];
  gridWidth: number;
  gridHeight: number;
};

type AppProps = {
  user: User;
};

export default function App({ user }: AppProps) {
  const [language, setLanguage] = usePersistentLanguage();
  const text = appText[language];
  const l = (value: string) => translateLiteral(value, language);
  const [appScreen, setAppScreen] = useState<AppScreen>("home");
  const [grid, setGrid] = useState<GridState>(createGrid);
  const [boardUnits, setBoardUnits] = useState<UnitData[]>([]);
  const [tokens, setTokens] = useState<TokenData[]>(() => loadTokens(user.uid));
  const [savedUnits, setSavedUnits] = useState<SavedUnitData[]>(() => loadSavedUnits(user.uid));
  const [backgroundImage, setBackgroundImage] = useState<string | null>(defaultBackgroundImage);
  const [backgroundImagePath, setBackgroundImagePath] = useState<string | null>(null);
  const [backgroundImageMode, setBackgroundImageMode] = useState<BattleBackgroundImageMode>("default");

  const [mode, setMode] = useState<Mode>("select");
  const [currentTeam, setCurrentTeam] = useState<Team>("blue");
  const [battleTurnTeam, setBattleTurnTeam] = useState<Team>("blue");
  const [battlePhase, setBattlePhase] = useState<BattlePhase>("movement");
  const [isBattleStarted, setIsBattleStarted] = useState(false);
  const [battleInitialTeamTokenCounts, setBattleInitialTeamTokenCounts] = useState<Record<Team, number>>({ blue: 0, green: 0 });
  const [appliedTeamMoraleLossThresholds, setAppliedTeamMoraleLossThresholds] = useState<Record<Team, number[]>>({
    blue: [],
    green: [],
  });
  const [isBattleStartModalOpen, setIsBattleStartModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [victoryState, setVictoryState] = useState<VictoryState | null>(null);
  const [revealedCellsByTeam, setRevealedCellsByTeam] = useState<Record<Team, string[]>>({ blue: [], green: [] });
  const [currentLayer, setCurrentLayer] = useState(0);
  const [currentHeight, setCurrentHeight] = useState(0);
  const [heightBrushSize, setHeightBrushSize] = useState(1);
  const [isPaintingHeight, setIsPaintingHeight] = useState(false);
  const [heightBrushPosition, setHeightBrushPosition] = useState<Point | null>(null);
  const [rightPanel, setRightPanel] = useState<RightPanel>("tokens");
  const [isTokenCreatorOpen, setIsTokenCreatorOpen] = useState(false);
  const [isNationCreatorOpen, setIsNationCreatorOpen] = useState(false);
  const [editingNationId, setEditingNationId] = useState<string | null>(null);
  const [nationForm, setNationForm] = useState<NationFormData>(() => createEmptyNationForm());
  const [nations, setNations] = useState<NationData[]>(() => loadNations(user.uid));
  const [teamNations, setTeamNations] = useState<Record<Team, TeamNationSelection>>(() => loadTeamNations(user.uid));
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [selectedSavedUnitId, setSelectedSavedUnitId] = useState<string | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [movingUnitId, setMovingUnitId] = useState<string | null>(null);
  const [attackingUnitId, setAttackingUnitId] = useState<string | null>(null);
  const [attackTargetUnitId, setAttackTargetUnitId] = useState<string | null>(null);
  const [movementPath, setMovementPath] = useState<Point[]>([]);
  const [movementCursorCell, setMovementCursorCell] = useState<Point | null>(null);
  const [pendingMovementRoutes, setPendingMovementRoutes] = useState<PendingMovementRoute[]>([]);
  const [pendingAttackTargets, setPendingAttackTargets] = useState<PendingAttackTarget[]>([]);
  const [movementAnimationOffsets, setMovementAnimationOffsets] = useState<Record<string, Point>>({});
  const [movementAnimationCells, setMovementAnimationCells] = useState<Record<string, Point>>({});
  const [isMovementAnimating, setIsMovementAnimating] = useState(false);
  const [movedUnitIds, setMovedUnitIds] = useState<string[]>([]);
  const [attackedUnitIds, setAttackedUnitIds] = useState<string[]>([]);
  const [attackParticleEffects, setAttackParticleEffects] = useState<AttackParticleEffect[]>([]);
  const [unitModalId, setUnitModalId] = useState<string | null>(null);
  const [savedUnitModalId, setSavedUnitModalId] = useState<string | null>(null);
  const [moraleModalUnitId, setMoraleModalUnitId] = useState<string | null>(null);
  const [moraleDraft, setMoraleDraft] = useState("100");
  const [resizeDrag, setResizeDrag] = useState<ResizeDragState | null>(null);
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [dragTargetCell, setDragTargetCell] = useState<Point | null>(null);
  const [tokenForm, setTokenForm] = useState<TokenFormData>(emptyTokenForm);
  const [editingToken, setEditingToken] = useState<EditingTokenState | null>(null);
  const [editForm, setEditForm] = useState<TokenFormData>(emptyTokenForm);
  const [unitFilter, setUnitFilter] = useState<"TODOS" | TokenType>("TODOS");
  const [rulerStart, setRulerStart] = useState<Point | null>(null);
  const [rulerEnd, setRulerEnd] = useState<Point | null>(null);
  const [rulerCursorPosition, setRulerCursorPosition] = useState<Point | null>(null);
  const [isRulerDrawing, setIsRulerDrawing] = useState(false);
  const [gridWidthDraft, setGridWidthDraft] = useState(String(grid.width));
  const [gridHeightDraft, setGridHeightDraft] = useState(String(grid.height));
  const [pendingGridSize, setPendingGridSize] = useState<PendingGridSize | null>(null);
  const [savedSkins, setSavedSkins] = useState<SavedSkinData[]>([]);
  const [skinAccessories, setSkinAccessories] = useState<SkinAccessoryData[]>([]);
  const [areSkinsLoaded, setAreSkinsLoaded] = useState(false);
  const [status, setStatus] = useState("Listo");
  const [isUserLibraryReady, setIsUserLibraryReady] = useState(false);

  const [currentBattleId, setCurrentBattleId] = useState<string | null>(null);
  const [battleTitle, setBattleTitle] = useState(() => appText[language].untitledBattle);
  const [isBattleListOpen, setIsBattleListOpen] = useState(false);
  const [battleSummaries, setBattleSummaries] = useState<BattleSummary[]>([]);
  const [isSavingBattle, setIsSavingBattle] = useState(false);
  const [isLoadingBattles, setIsLoadingBattles] = useState(false);
  const [battleLog, setBattleLog] = useState<BattleLogEntry[]>([]);
  const [isBattleLogOpen, setIsBattleLogOpen] = useState(false);
  const [expandedLogEntryId, setExpandedLogEntryId] = useState<string | null>(null);
  const [battleTurnNumber, setBattleTurnNumber] = useState(1);
  const [boardZoom, setBoardZoom] = useState(1);
  const [boardPan, setBoardPan] = useState<Point>({ x: 0, y: 0 });
  const [boardFrameSize, setBoardFrameSize] = useState({ width: 0, height: 0 });
  const [panStart, setPanStart] = useState<{ mouseX: number; mouseY: number; panX: number; panY: number } | null>(null);
  const [visibleGridRange, setVisibleGridRange] = useState<VisibleGridRange>(() => getFullVisibleGridRange(createGrid()));
  const boardFrameRef = useRef<HTMLDivElement | null>(null);
  const gridBoardRef = useRef<HTMLDivElement | null>(null);
  const suppressUnitClickAfterResizeRef = useRef(false);
  const shouldInitializeMinZoomRef = useRef(true);
  const shouldCenterAfterInitialZoomRef = useRef(false);
  const attackEffectTimeoutsRef = useRef<number[]>([]);
  const lastSavedUserLibraryRef = useRef("");

  const selectedUnit = boardUnits.find((unit) => unit.id === selectedUnitId) ?? null;
  const modalUnit = boardUnits.find((unit) => unit.id === unitModalId) ?? null;
  const moraleModalUnit = boardUnits.find((unit) => unit.id === moraleModalUnitId) ?? null;
  const savedModalUnit = savedUnits.find((unit) => unit.id === savedUnitModalId) ?? null;
  const selectedToken = tokens.find((token) => token.id === selectedTokenId) ?? null;
  const selectedSavedUnit = savedUnits.find((unit) => unit.id === selectedSavedUnitId) ?? null;
  const movingUnit = boardUnits.find((unit) => unit.id === movingUnitId) ?? null;
  const attackingUnit = boardUnits.find((unit) => unit.id === attackingUnitId) ?? null;
  const dragPreview = getDragPreview();
  const isDraggingPlacement = dragPayload !== null;
  const shouldShowHeightOverlay = mode === "height" || isDraggingPlacement;
  const fitZoom = getFitZoom(grid, boardFrameSize);
  const minBoardZoom = Math.min(1, fitZoom);
  const visibleCells = useMemo(() => renderCells(grid, visibleGridRange), [grid, visibleGridRange]);
  const visionBoardUnits = useMemo(
    () => getUnitsWithAnimationCells(boardUnits, movementAnimationCells),
    [boardUnits, movementAnimationCells],
  );
  const currentVisibleCellKeys = useMemo(
    () => (isBattleStarted ? getTeamVisibleCellKeys(grid, visionBoardUnits, battleTurnTeam) : new Set<string>()),
    [grid, visionBoardUnits, battleTurnTeam, isBattleStarted],
  );
  const revealedCellKeys = useMemo(
    () => new Set(revealedCellsByTeam[battleTurnTeam]),
    [revealedCellsByTeam, battleTurnTeam],
  );
  const exploredCellKeys = useMemo(
    () => new Set([...revealedCellKeys, ...currentVisibleCellKeys]),
    [revealedCellKeys, currentVisibleCellKeys],
  );
  const visibleBoardUnits = useMemo(
    () =>
      boardUnits.filter(
        (unit) =>
          unit.layer === currentLayer &&
          unitIntersectsRange(unit, visibleGridRange) &&
          isUnitVisibleInBattle(unit, isBattleStarted, battleTurnTeam, exploredCellKeys),
      ),
    [boardUnits, currentLayer, visibleGridRange, isBattleStarted, battleTurnTeam, exploredCellKeys],
  );
  const selectedUnitSummary = useMemo(
    () => summarizeTokens(modalUnit?.tokens ?? [], unitFilter),
    [modalUnit, unitFilter],
  );
  const selectedBoardUnitSummary = useMemo(
    () => summarizeTokens(selectedUnit?.tokens ?? [], unitFilter),
    [selectedUnit, unitFilter],
  );
  const selectedBattleUnitSummary = useMemo(
    () => summarizeTokens(selectedUnit?.tokens ?? [], "TODOS"),
    [selectedUnit],
  );
  const savedUnitSummary = useMemo(
    () => summarizeTokens(savedModalUnit?.tokens ?? [], unitFilter),
    [savedModalUnit, unitFilter],
  );
  const battleTeamUnits = useMemo(
    () => boardUnits.filter((unit) => unit.team === battleTurnTeam),
    [boardUnits, battleTurnTeam],
  );
  const battleTeamTokenCount = useMemo(
    () => battleTeamUnits.reduce((total, unit) => total + unit.tokens.length, 0),
    [battleTeamUnits],
  );
  const availableAttackUnits = useMemo(
    () =>
      battleTeamUnits.filter(
        (unit) =>
          !attackedUnitIds.includes(unit.id) &&
          !pendingAttackTargets.some((pendingAttack) => pendingAttack.attackerId === unit.id),
      ),
    [battleTeamUnits, attackedUnitIds, pendingAttackTargets],
  );
  const selectedPendingAttack = selectedUnit
    ? pendingAttackTargets.find((pendingAttack) => pendingAttack.attackerId === selectedUnit.id) ?? null
    : null;
  const selectedAttackTargetUnit =
    selectedPendingAttack ? (boardUnits.find((unit) => unit.id === selectedPendingAttack.targetId) ?? null) : null;
  const selectedAttackContribution =
    selectedUnit && selectedAttackTargetUnit
      ? (getAttackContributions([selectedUnit], selectedAttackTargetUnit)[0] ?? null)
      : null;
  const selectedAttackDamage = selectedAttackContribution?.damage ?? 0;
  const pendingAttackTargetIds = useMemo(
    () => new Set(pendingAttackTargets.map((pendingAttack) => pendingAttack.targetId)),
    [pendingAttackTargets],
  );
  const pendingAttackIndicators = useMemo(
    () =>
      pendingAttackTargets
        .map((pendingAttack) => {
          const attacker = boardUnits.find((unit) => unit.id === pendingAttack.attackerId);
          const target = boardUnits.find((unit) => unit.id === pendingAttack.targetId);
          return attacker && target ? getAttackIndicator(attacker, target, grid) : null;
        })
        .filter((indicator): indicator is ReturnType<typeof getAttackIndicator> => indicator !== null),
    [boardUnits, grid, pendingAttackTargets],
  );
  const battleTeamNationSelection = teamNations[battleTurnTeam];
  const battleTeamNation = nations.find((nation) => nation.id === battleTeamNationSelection.nationId) ?? null;
  const battleTeamEra = getNationEra(battleTeamNation, battleTeamNationSelection.eraId);
  const movementRoute = movingUnit
    ? getMovementRoute(movingUnit, movementPath, movementCursorCell, grid, boardUnits)
    : null;
  const movementDistance =
    movementRoute && movementRoute.segments.length > 0 ? getRouteDistance(movementRoute.points) : null;
  const pendingMovementRouteViews = pendingMovementRoutes
    .map((route) => {
      const unit = boardUnits.find((boardUnit) => boardUnit.id === route.unitId);
      return unit ? getMovementRouteFromPoints(route.points, unit, grid, boardUnits) : null;
    })
    .filter((route): route is ReturnType<typeof getMovementRouteFromPoints> => route !== null);
  const isAttackTargetingActive =
    isBattleStarted &&
    battlePhase === "attack" &&
    availableAttackUnits.length > 0;
  const attackRanges =
    isBattleStarted &&
    battlePhase === "attack" &&
    selectedUnit?.team === battleTurnTeam &&
    !attackedUnitIds.includes(selectedUnit.id)
      ? getAttackRanges(selectedUnit, selectedBattleUnitSummary, grid)
      : null;

  useEffect(() => resetMapStorage(), []);
  useEffect(() => {
    return () => {
      attackEffectTimeoutsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId));
    };
  }, []);
  useEffect(() => {
    let isCurrentUser = true;

    async function syncUserLibrary() {
      const localLibrary: UserLibraryData = {
        tokens: loadTokens(user.uid),
        savedUnits: loadSavedUnits(user.uid),
        nations: loadNations(user.uid),
      };

      setIsUserLibraryReady(false);
      setTeamNations(loadTeamNations(user.uid));
      setStatus("Cargando biblioteca...");

      try {
        const cloudLibrary = await loadUserLibrary(user.uid);
        if (!isCurrentUser) return;

        const mergedLibrary = cloudLibrary
          ? mergeLibraries(cloudLibrary, localLibrary)
          : localLibrary;

        applyUserLibrary(mergedLibrary, true);
        setIsUserLibraryReady(true);

        if (!cloudLibrary || mergedLibrary !== cloudLibrary) {
          await saveUserLibrary(user.uid, mergedLibrary);
        }

        if (isCurrentUser) setStatus("Biblioteca sincronizada");
      } catch (error) {
        console.error("No se pudo sincronizar la biblioteca con Firestore", error);
        if (!isCurrentUser) return;
        setIsUserLibraryReady(true);
        setStatus("No se pudo sincronizar la biblioteca");
      }
    }

    void syncUserLibrary();

    return () => {
      isCurrentUser = false;
    };
  }, [user.uid]);
  useEffect(() => {
    if (!isUserLibraryReady) return;
    saveTokens(tokens, user.uid);
  }, [isUserLibraryReady, tokens, user.uid]);
  useEffect(() => {
    if (!isUserLibraryReady) return;
    saveSavedUnits(savedUnits, user.uid);
  }, [isUserLibraryReady, savedUnits, user.uid]);
  useEffect(() => {
    if (!isUserLibraryReady) return;
    saveNations(nations, user.uid);
  }, [isUserLibraryReady, nations, user.uid]);
  useEffect(() => {
    if (!isUserLibraryReady) return;

    const userLibrary: UserLibraryData = { tokens, savedUnits, nations };
    const serializedLibrary = JSON.stringify(userLibrary);
    if (serializedLibrary === lastSavedUserLibraryRef.current) return;

    lastSavedUserLibraryRef.current = serializedLibrary;
    void saveUserLibrary(user.uid, userLibrary).then(() => {
      setStatus("Biblioteca guardada en la nube");
    }).catch((error) => {
      console.error("No se pudo guardar la biblioteca en Firestore", error);
      lastSavedUserLibraryRef.current = "";
      setStatus(`Error al guardar: ${error instanceof Error ? error.message : String(error)}`);
    });
  }, [isUserLibraryReady, nations, savedUnits, tokens, user.uid]);
  useEffect(() => saveTeamNations(teamNations, user.uid), [teamNations, user.uid]);
  useEffect(() => {
    let isCancelled = false;
    setAreSkinsLoaded(false);
    Promise.all([listSavedSkins(user.uid), listSkinAccessories(user.uid)])
      .then(([loadedSkins, loadedAccessories]) => {
        if (isCancelled) return;
        setSavedSkins(loadedSkins);
        setSkinAccessories(loadedAccessories);
        setAreSkinsLoaded(true);
      })
      .catch((error) => console.error("No se pudieron cargar las skins o los accesorios", error));
    return () => { isCancelled = true; };
  }, [user.uid]);
  // Las plantillas de token con skin se recalculan con los totales actuales de la skin (por si la skin o sus
  // accesorios cambiaron despues de guardar el token). Solo cuando ya se han cargado skins y accesorios,
  // para no quitarles la skin mientras cargan. Solo se tocan las estadisticas que modifica la skin.
  useEffect(() => {
    if (!areSkinsLoaded || !isUserLibraryReady) return;
    setTokens((previous) => {
      let changed = false;
      const next = previous.map((token) => {
        if (!token.skinId && !token.skinModifiers) return token;
        const skin = savedSkins.find((item) => item.id === token.skinId);
        const recalculated = applyFormToToken(token, tokenToForm(token), skin ? getLiveSkinStats(skin, skinAccessories) : null);
        if (!recalculated) return token;
        const skinFields = {
          baseArmor: recalculated.baseArmor,
          currentArmor: recalculated.currentArmor,
          damage: recalculated.damage,
          aim: recalculated.aim,
          speed: recalculated.speed,
          skinModifiers: recalculated.skinModifiers,
          skinId: skin ? token.skinId : null,
        };
        const isSame = (Object.keys(skinFields) as (keyof typeof skinFields)[]).every(
          (key) => JSON.stringify(token[key] ?? null) === JSON.stringify(skinFields[key] ?? null),
        );
        if (isSame) return token;
        changed = true;
        return { ...token, ...skinFields };
      });
      return changed ? next : previous;
    });
  }, [areSkinsLoaded, isUserLibraryReady, savedSkins, skinAccessories]);
  useEffect(() => {
    if (appScreen !== "game") return;

    const frame = boardFrameRef.current;
    if (!frame) return;

    const resizeObserver = new ResizeObserver(([entry]) => {
      setBoardFrameSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });

    resizeObserver.observe(frame);
    return () => resizeObserver.disconnect();
  }, [appScreen]);

  useEffect(() => {
    if (shouldInitializeMinZoomRef.current && boardFrameSize.width > 0 && boardFrameSize.height > 0) {
      shouldInitializeMinZoomRef.current = false;
      shouldCenterAfterInitialZoomRef.current = true;
      setBoardPan({ x: 0, y: 0 });
      setBoardZoom(minBoardZoom);
      return;
    }

    setBoardZoom((currentZoom) => clamp(currentZoom, minBoardZoom, 3));
  }, [minBoardZoom, boardFrameSize.width, boardFrameSize.height]);

  useLayoutEffect(() => {
    if (!shouldCenterAfterInitialZoomRef.current) return;
    if (boardFrameSize.width <= 0 || boardFrameSize.height <= 0) return;

    const animationFrame = window.requestAnimationFrame(() => {
      shouldCenterAfterInitialZoomRef.current = false;
      centerBoardOnGrid(false);
    });

    return () => window.cancelAnimationFrame(animationFrame);
  }, [boardZoom, boardFrameSize.width, boardFrameSize.height]);

  useEffect(() => {
    if (!isPaintingHeight) return;

    function stopPainting() {
      setIsPaintingHeight(false);
    }

    window.addEventListener("mouseup", stopPainting);
    return () => window.removeEventListener("mouseup", stopPainting);
  }, [isPaintingHeight]);

  useEffect(() => {
    if (!isBattleStarted) return;

    setRevealedCellsByTeam((previous) => mergeRevealedCells(previous, battleTurnTeam, currentVisibleCellKeys));
  }, [isBattleStarted, battleTurnTeam, currentVisibleCellKeys]);

  useEffect(() => {
    if (!isBattleStarted || !selectedUnit) return;
    if (selectedUnit.team !== battleTurnTeam) {
      setSelectedUnitId(null);
      return;
    }
    if (isUnitVisibleInBattle(selectedUnit, true, battleTurnTeam, exploredCellKeys)) return;

    setSelectedUnitId(null);
  }, [isBattleStarted, selectedUnit, battleTurnTeam, exploredCellKeys]);

  useEffect(() => {
    if (!isBattleStarted || victoryState) return;

    const defeatedTeam = getDefeatedTeam(boardUnits);
    if (!defeatedTeam) return;

    declareVictory(getOpposingTeam(defeatedTeam), defeatedTeam, "elimination");
  }, [isBattleStarted, victoryState, boardUnits]);

  useLayoutEffect(() => {
    const frame = boardFrameRef.current;
    const board = gridBoardRef.current;
    if (!frame || !board) return;

    const nextRange = getMeasuredVisibleGridRange(grid, frame, board);
    setVisibleGridRange((currentRange) => (areRangesEqual(currentRange, nextRange) ? currentRange : nextRange));
  }, [grid.width, grid.height, boardFrameSize.width, boardFrameSize.height, boardPan.x, boardPan.y, boardZoom]);

  useEffect(() => {
    if (!resizeDrag) return;
    const activeResize = resizeDrag;

    function handleResizeMove(event: MouseEvent) {
      resizeUnitFromPointer(activeResize.unitId, event.clientX, event.clientY);
    }

    function stopResize() {
      suppressUnitClickAfterResizeRef.current = true;
      setResizeDrag(null);
      window.setTimeout(() => {
        suppressUnitClickAfterResizeRef.current = false;
      }, 0);
    }

    window.addEventListener("mousemove", handleResizeMove);
    window.addEventListener("mouseup", stopResize);

    return () => {
      window.removeEventListener("mousemove", handleResizeMove);
      window.removeEventListener("mouseup", stopResize);
    };
  }, [resizeDrag, boardUnits, grid]);

  useEffect(() => {
    if (!dragPayload) return;

    function getCellFromClient(clientX: number, clientY: number): Point | null {
      const board = gridBoardRef.current;
      if (!board) return null;
      return getBoardPointerFromClient(board, clientX, clientY, grid)?.cell ?? null;
    }

    function handlePointerMove(event: MouseEvent) {
      const nextCell = getCellFromClient(event.clientX, event.clientY);
      setDragTargetCell((currentCell) => (arePointsEqual(currentCell, nextCell) ? currentCell : nextCell));
    }

    function handlePointerUp(event: MouseEvent) {
      const cell = getCellFromClient(event.clientX, event.clientY);

      if (cell) {
        if (dragPayload.kind === "token") {
          const token = tokens.find((item) => item.id === dragPayload.tokenId);
          if (token) placeToken(token, cell);
        }

        if (dragPayload.kind === "savedUnit") {
          const unit = savedUnits.find((item) => item.id === dragPayload.unitId);
          if (unit) placeSavedUnit(unit, cell);
        }

        if (dragPayload.kind === "boardUnit") {
          moveUnit(dragPayload.unitId, cell);
        }
      }

      finishDrag();
    }

    window.addEventListener("mousemove", handlePointerMove);
    window.addEventListener("mouseup", handlePointerUp);

    return () => {
      window.removeEventListener("mousemove", handlePointerMove);
      window.removeEventListener("mouseup", handlePointerUp);
    };
  }, [dragPayload, tokens, savedUnits, grid, boardUnits, currentLayer, currentTeam]);

  function changeMode(nextMode: Mode) {
    if (isBattleStarted && nextMode !== "select" && nextMode !== "ruler") return;

    setMode(nextMode);
    clearMovementRoute();
    setDragPayload(null);
    setDragTargetCell(null);
    setResizeDrag(null);
    setIsPaintingHeight(false);
    setHeightBrushPosition(null);
    setRulerStart(null);
    setRulerEnd(null);
    setRulerCursorPosition(null);
    setIsRulerDrawing(false);
    setStatus(modeLabel(nextMode));
  }

  function exportBattleLogToPdf() {
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;

    const teamColor = (team: string) => team === "blue" ? "#2f6f8f" : "#2e8a57";
    const rows = battleLog.map((entry) => {
      const snapshotHtml = entry.snapshot ? renderSnapshotToHtml(entry.snapshot) : "";
      return `
        <div style="border:1px solid #ddd;border-radius:6px;padding:10px;margin-bottom:8px;">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span style="background:${teamColor(entry.team)};color:#fff;padding:2px 8px;border-radius:4px;font-size:12px;">${formatTeam(entry.team)}</span>
            <span style="font-weight:600;">Turno ${entry.turn}</span>
            <span style="color:#687680;">${formatLogAction(entry.action, l)}</span>
            <span>${translateStatus(entry.description, language)}</span>
            <span style="color:#999;font-size:12px;">${new Date(entry.timestamp).toLocaleTimeString()}</span>
          </div>
          ${snapshotHtml ? `<div style="margin-top:8px;">${snapshotHtml}</div>` : ""}
        </div>
      `;
    }).join("");

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head><title>${l("Log de batalla")} - ${battleTitle}</title>
      <style>body{font-family:sans-serif;padding:20px;max-width:900px;margin:0 auto;}h1{font-size:18px;}</style>
      </head>
      <body>
        <h1>${l("Log de batalla")} - ${battleTitle}</h1>
        ${rows}
      </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  }

  function createBattleSnapshot(): BattleSnapshot {
    return {
      boardUnits: boardUnits.map((unit) => ({ ...unit, tokens: unit.tokens.map((t) => ({ ...t })) })),
      gridWidth: grid.width,
      gridHeight: grid.height,
    };
  }

  function addLogEntry(action: BattleLogAction, description: string, team: Team, phase: BattlePhase, turn: number, includeSnapshot = true) {
    const entry: BattleLogEntry = {
      id: createId(),
      turn,
      team,
      phase,
      action,
      description,
      timestamp: Date.now(),
      snapshot: includeSnapshot ? createBattleSnapshot() : null,
    };
    setBattleLog((prev) => [...prev, entry]);
  }

  function startBattle() {
    if (isMovementAnimating) return;

    const initializedUnits = boardUnits.map(initializeUnitMorale);
    const initialTeamTokenCounts = getTeamLivingTokenCounts(initializedUnits);

    setBoardUnits(initializedUnits);
    setBattleInitialTeamTokenCounts(initialTeamTokenCounts);
    setAppliedTeamMoraleLossThresholds({ blue: [], green: [] });
    setVictoryState(null);
    setIsBattleStarted(true);
    setIsBattleStartModalOpen(false);
    setBattleTurnTeam(currentTeam);
    setBattlePhase("movement");
    setMovedUnitIds([]);
    setAttackedUnitIds([]);
    setPendingMovementRoutes([]);
    setPendingAttackTargets([]);
    setMovementAnimationOffsets({});
    setMovementAnimationCells({});
    setMode("select");
    setDragPayload(null);
    setDragTargetCell(null);
    setResizeDrag(null);
    clearMovementRoute();
    clearAttackTargeting();
    setUnitModalId(null);
    setSavedUnitModalId(null);
    setMoraleModalUnitId(null);
    setIsTokenCreatorOpen(false);
    setIsNationCreatorOpen(false);
    setEditingToken(null);
    setEditingNationId(null);
    setIsPaintingHeight(false);
    setHeightBrushPosition(null);
    setBattleLog([]);
    setBattleTurnNumber(1);
    setStatus("Batalla iniciada");
    addLogEntry("initial_position", "Posición inicial de las unidades", currentTeam, "movement", 0);
    addLogEntry("battle_start", `Batalla iniciada - Turno del bando ${formatTeam(currentTeam)}`, currentTeam, "movement", 1);
  }

  function declareVictory(winnerTeam: Team, defeatedTeam: Team, reason: VictoryReason) {
    setVictoryState({ winnerTeam, defeatedTeam, reason });
    setIsMovementAnimating(false);
    setPendingMovementRoutes([]);
    setMovementAnimationOffsets({});
    setMovementAnimationCells({});
    clearMovementRoute();
    clearAttackTargeting();
    setPendingAttackTargets([]);
    setMoraleModalUnitId(null);
    setStatus(`Victoria del bando ${formatTeam(winnerTeam)}`);
    addLogEntry("victory", `Victoria del bando ${formatTeam(winnerTeam)} por ${reason === "elimination" ? "eliminación" : "rendición"}`, winnerTeam, battlePhase, battleTurnNumber);
  }

  function surrenderActiveTeam() {
    if (!isBattleStarted || isMovementAnimating || victoryState) return;

    addLogEntry("surrender", `El bando ${formatTeam(battleTurnTeam)} se ha rendido`, battleTurnTeam, battlePhase, battleTurnNumber);
    declareVictory(getOpposingTeam(battleTurnTeam), battleTurnTeam, "surrender");
  }

  function startNewBattleFromHome() {
    const battleId = createId();

    resetSceneToStartMenu();
    setCurrentBattleId(battleId);
    setBattleTitle(`Batalla ${new Date().toLocaleString()}`);
    setAppScreen("game");
    setStatus("Nueva batalla preparada");
  }

  function resetSceneToStartMenu() {
    const freshGrid = createGrid();

    attackEffectTimeoutsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId));
    attackEffectTimeoutsRef.current = [];
    shouldInitializeMinZoomRef.current = true;
    shouldCenterAfterInitialZoomRef.current = false;

    setGrid(freshGrid);
    setBoardUnits([]);
    setBackgroundImage(defaultBackgroundImage);
    setBackgroundImagePath(null);
    setBackgroundImageMode("default");
    setCurrentLayer(0);
    setCurrentTeam("blue");
    setCurrentHeight(0);
    setHeightBrushSize(1);
    setIsPaintingHeight(false);
    setHeightBrushPosition(null);
    setIsBattleStarted(false);
    setIsBattleStartModalOpen(false);
    setVictoryState(null);
    setBattleTurnTeam("blue");
    setBattlePhase("movement");
    setBattleInitialTeamTokenCounts({ blue: 0, green: 0 });
    setAppliedTeamMoraleLossThresholds({ blue: [], green: [] });
    setRevealedCellsByTeam({ blue: [], green: [] });
    setSelectedTokenId(null);
    setSelectedSavedUnitId(null);
    setSelectedUnitId(null);
    setMovedUnitIds([]);
    setAttackedUnitIds([]);
    setPendingMovementRoutes([]);
    setPendingAttackTargets([]);
    setMovementAnimationOffsets({});
    setMovementAnimationCells({});
    setIsMovementAnimating(false);
    setAttackParticleEffects([]);
    setUnitModalId(null);
    setSavedUnitModalId(null);
    setMoraleModalUnitId(null);
    setResizeDrag(null);
    setDragPayload(null);
    setDragTargetCell(null);
    setRulerStart(null);
    setRulerEnd(null);
    setRulerCursorPosition(null);
    setIsRulerDrawing(false);
    setGridWidthDraft(String(freshGrid.width));
    setGridHeightDraft(String(freshGrid.height));
    setPendingGridSize(null);
    setMode("select");
    setAppScreen("home");
    setBoardZoom(1);
    setBoardPan({ x: 0, y: 0 });
    setBoardFrameSize({ width: 0, height: 0 });
    setVisibleGridRange(getFullVisibleGridRange(freshGrid));
    setCurrentBattleId(null);
    setBattleTitle("Batalla sin nombre");
    setBattleLog([]);
    setBattleTurnNumber(1);
    setIsBattleLogOpen(false);
    setExpandedLogEntryId(null);
    clearMovementRoute();
    clearAttackTargeting();
    resetMapStorage();
    setStatus("Escena reiniciada");
  }

  function getCurrentBattleData(battleId: string): BattleData {
    return {
      id: battleId,
      title: battleTitle.trim() || "Batalla sin nombre",
      grid,
      backgroundImage: backgroundImageMode === "custom" ? backgroundImage : null,
      backgroundImagePath: backgroundImageMode === "custom" ? backgroundImagePath : null,
      backgroundImageMode,
      boardUnits,
      teamNations,
      currentTeam,
      battleTurnTeam,
      battlePhase,
      isBattleStarted,
      currentLayer,
      revealedCellsByTeam,
      movedUnitIds,
      attackedUnitIds,
      victoryState,
      selectedUnitId,
      movingUnitId,
      attackingUnitId,
      attackTargetUnitId,
      movementPath,
      pendingMovementRoutes,
      pendingAttackTargets,
      battleInitialTeamTokenCounts,
      appliedTeamMoraleLossThresholds,
      battleLog,
      battleTurnNumber,
    };
  }

  async function saveCurrentBattle() {
    if (isSavingBattle) return;

    setIsSavingBattle(true);
    setStatus("Guardando batalla...");

    try {
      const battleId = currentBattleId ?? createId();
      setCurrentBattleId(battleId);
      const savedBattleId = await saveUserBattle(user.uid, getCurrentBattleData(battleId));
      setCurrentBattleId(savedBattleId);
      setBackgroundImagePath(
        backgroundImageMode === "custom" && backgroundImage
          ? `users/${user.uid}/battles/${savedBattleId}/background.webp`
          : null,
      );
      setStatus("Batalla guardada");
    } catch (error) {
      console.error("No se pudo guardar la batalla en Firestore", error);
      setStatus("No se pudo guardar la batalla");
    } finally {
      setIsSavingBattle(false);
    }
  }

  async function openBattleList() {
    setIsBattleListOpen(true);
    setIsLoadingBattles(true);
    setStatus("Cargando batallas...");

    try {
      setBattleSummaries(await listUserBattles(user.uid));
      setStatus("Batallas cargadas");
    } catch (error) {
      console.error("No se pudieron cargar las batallas de Firestore", error);
      setStatus("No se pudieron cargar las batallas");
    } finally {
      setIsLoadingBattles(false);
    }
  }

  async function loadSavedBattle(battleId: string) {
    setIsLoadingBattles(true);
    setStatus("Cargando batalla...");

    try {
      const battle = await loadUserBattle(user.uid, battleId);
      if (!battle) {
        setStatus("No se encontro la batalla");
        return;
      }

      applyBattleData(battle);
      setIsBattleListOpen(false);
      setStatus("Batalla cargada");
    } catch (error) {
      console.error("No se pudo cargar la batalla de Firestore", error);
      setStatus("No se pudo cargar la batalla");
    } finally {
      setIsLoadingBattles(false);
    }
  }

  function applyBattleData(battle: BattleData) {
    attackEffectTimeoutsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId));
    attackEffectTimeoutsRef.current = [];
    shouldInitializeMinZoomRef.current = true;
    shouldCenterAfterInitialZoomRef.current = false;

    setCurrentBattleId(battle.id);
    setBattleTitle(battle.title);
    setGrid(battle.grid);
    setBoardUnits(battle.boardUnits);
    setBackgroundImage(battle.backgroundImageMode === "default" ? defaultBackgroundImage : battle.backgroundImage);
    setBackgroundImagePath(battle.backgroundImagePath ?? null);
    setBackgroundImageMode(battle.backgroundImageMode ?? (battle.backgroundImagePath || battle.backgroundImage ? "custom" : "default"));
    setTeamNations(battle.teamNations);
    setCurrentTeam(battle.currentTeam);
    setBattleTurnTeam(battle.battleTurnTeam);
    setBattlePhase(battle.battlePhase);
    setIsBattleStarted(battle.isBattleStarted);
    setBattleInitialTeamTokenCounts(battle.battleInitialTeamTokenCounts ?? getTeamLivingTokenCounts(battle.boardUnits));
    setAppliedTeamMoraleLossThresholds(battle.appliedTeamMoraleLossThresholds ?? { blue: [], green: [] });
    setCurrentLayer(battle.currentLayer);
    setRevealedCellsByTeam(battle.revealedCellsByTeam);
    setMovedUnitIds(battle.movedUnitIds);
    setAttackedUnitIds(battle.attackedUnitIds);
    setVictoryState(battle.victoryState);
    setSelectedUnitId(battle.selectedUnitId);
    setMovingUnitId(battle.movingUnitId);
    setAttackingUnitId(battle.attackingUnitId);
    setAttackTargetUnitId(battle.attackTargetUnitId);
    setMovementPath(battle.movementPath);
    setPendingMovementRoutes(battle.pendingMovementRoutes);
    setPendingAttackTargets(battle.pendingAttackTargets ?? []);
    setBattleLog(Array.isArray(battle.battleLog) ? battle.battleLog as BattleLogEntry[] : []);
    setBattleTurnNumber(typeof battle.battleTurnNumber === "number" ? battle.battleTurnNumber : 1);
    setGridWidthDraft(String(battle.grid.width));
    setGridHeightDraft(String(battle.grid.height));
    setSelectedTokenId(null);
    setSelectedSavedUnitId(null);
    setMovementCursorCell(null);
    setMovementAnimationOffsets({});
    setMovementAnimationCells({});
    setAttackParticleEffects([]);
    setUnitModalId(null);
    setSavedUnitModalId(null);
    setMoraleModalUnitId(null);
    setResizeDrag(null);
    setDragPayload(null);
    setDragTargetCell(null);
    setPendingGridSize(null);
    setIsBattleStartModalOpen(false);
    setMode("select");
    setAppScreen("game");
    setBoardZoom(1);
    setBoardPan({ x: 0, y: 0 });
    setVisibleGridRange(getFullVisibleGridRange(battle.grid));
    clearMovementRoute();
    clearAttackTargeting();
  }

  function passBattleTurn() {
    if (isMovementAnimating || victoryState) return;

    const nextTeam = getOpposingTeam(battleTurnTeam);
    const nextTurn = battleTurnNumber + 1;
    setBattleTurnNumber(nextTurn);
    setBattleTurnTeam(nextTeam);
    setBattlePhase("movement");
    setSelectedUnitId(null);
    setUnitModalId(null);
    setMoraleModalUnitId(null);
    setMovedUnitIds([]);
    setAttackedUnitIds([]);
    setPendingMovementRoutes([]);
    setPendingAttackTargets([]);
    setMovementAnimationOffsets({});
    setMovementAnimationCells({});
    clearMovementRoute();
    clearAttackTargeting();
    setStatus(`Turno del bando ${formatTeam(nextTeam)}`);
    addLogEntry("turn_start", `Turno ${nextTurn} - Bando ${formatTeam(nextTeam)}`, nextTeam, "movement", nextTurn);
  }

  function clearMovementRoute() {
    setMovingUnitId(null);
    setMovementPath([]);
    setMovementCursorCell(null);
  }

  function clearAttackTargeting() {
    setAttackingUnitId(null);
    setAttackTargetUnitId(null);
  }

  function startDrag(payload: DragPayload) {
    setDragPayload(payload);

    if (payload.kind === "token") {
      setSelectedTokenId(payload.tokenId);
      setMode("tokens");
      setStatus("Arrastra el token hasta una casilla o unidad");
    }

    if (payload.kind === "savedUnit") {
      setSelectedSavedUnitId(payload.unitId);
      setMode("units");
      setStatus("Arrastra la unidad guardada hasta el tablero");
    }

    if (payload.kind === "boardUnit") {
      setSelectedUnitId(payload.unitId);
      setStatus("Arrastra la unidad hasta su nueva casilla");
    }
  }

  function finishDrag() {
    setDragPayload(null);
    setDragTargetCell(null);
  }

  function handleBoardDragOver(event: DragEvent<HTMLDivElement>) {
    if (!dragPayload) return;

    event.preventDefault();
    const nextCell = getCellFromBoardEvent(event, grid);
    setDragTargetCell((currentCell) => (arePointsEqual(currentCell, nextCell) ? currentCell : nextCell));
  }

  function handleBoardDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();

    const cell = getCellFromBoardEvent(event, grid);
    if (!dragPayload || !cell) {
      finishDrag();
      return;
    }

    if (dragPayload.kind === "token") {
      const token = tokens.find((item) => item.id === dragPayload.tokenId);
      if (token) placeToken(token, cell);
    }

    if (dragPayload.kind === "savedUnit") {
      const unit = savedUnits.find((item) => item.id === dragPayload.unitId);
      if (unit) placeSavedUnit(unit, cell);
    }

    if (dragPayload.kind === "boardUnit") {
      moveUnit(dragPayload.unitId, cell);
    }

    finishDrag();
  }

  function handleUnitDrop(event: DragEvent<HTMLDivElement>, unit: UnitData) {
    if (dragPayload?.kind !== "token") return;

    event.preventDefault();
    event.stopPropagation();

    const token = tokens.find((item) => item.id === dragPayload.tokenId);
    if (token) addTokenToUnit(unit.id, token);

    finishDrag();
  }

  function handleBoardWheel(event: React.WheelEvent<HTMLDivElement>) {
    event.preventDefault();

    const nextZoom = clamp(boardZoom + (event.deltaY < 0 ? 0.12 : -0.12), minBoardZoom, 3);
    setBoardZoom(nextZoom);
  }

  function resetRuler() {
    setRulerStart(null);
    setRulerEnd(null);
    setRulerCursorPosition(null);
    setIsRulerDrawing(false);
    setStatus("Regla reiniciada");
  }

  function startBoardPan(event: React.MouseEvent<HTMLDivElement>) {
    if (event.button !== 2) return;

    event.preventDefault();
    if (isBattleStarted && battlePhase === "movement" && movingUnitId) {
      queueMovementRoute();
      return;
    }

    if (mode === "ruler") {
      resetRuler();
    }

    setPanStart({
      mouseX: event.clientX,
      mouseY: event.clientY,
      panX: boardPan.x,
      panY: boardPan.y,
    });
  }

  function moveBoardPan(event: React.MouseEvent<HTMLDivElement>) {
    if (!panStart) return;

    setBoardPan({
      x: panStart.panX + event.clientX - panStart.mouseX,
      y: panStart.panY + event.clientY - panStart.mouseY,
    });
  }

  function stopBoardPan() {
    setPanStart(null);
  }

  function centerBoardOnGrid(updateStatus = true) {
    const frame = boardFrameRef.current;
    const board = gridBoardRef.current;
    if (!frame || !board) return;

    const frameRect = frame.getBoundingClientRect();
    const boardRect = board.getBoundingClientRect();
    const frameCenterX = frameRect.left + frameRect.width / 2;
    const frameCenterY = frameRect.top + frameRect.height / 2;
    const boardCenterX = boardRect.left + boardRect.width / 2;
    const boardCenterY = boardRect.top + boardRect.height / 2;

    setBoardPan((currentPan) => ({
      x: currentPan.x + frameCenterX - boardCenterX,
      y: currentPan.y + frameCenterY - boardCenterY,
    }));
    if (updateStatus) setStatus("Mapa centrado");
  }

  function handleCellClick(cell: Point) {
    if (mode === "height") {
      paintHeight(cell);
      return;
    }

    if (mode === "ruler") {
      if (!rulerStart || !isRulerDrawing) {
        setRulerStart(cell);
        setRulerEnd(cell);
        setRulerCursorPosition(getCellCenter(cell, grid));
        setIsRulerDrawing(true);
        setStatus("Punto inicial de la regla marcado");
      } else {
        setRulerEnd(cell);
        setRulerCursorPosition(getCellCenter(cell, grid));
        setIsRulerDrawing(false);
        setStatus(`Distancia: ${formatMeters(distanceInMeters(rulerStart, cell))}`);
      }
      return;
    }

    if (isBattleStarted && battlePhase === "movement" && movingUnit) {
      addMovementWaypoint(cell);
      return;
    }

    const unit = findUnitAt(boardUnits, cell, currentLayer);
    if (isBattleStarted && unit && unit.team !== battleTurnTeam) {
      setSelectedUnitId(null);
      setStatus("No puedes interactuar con el bando que no tiene el turno");
      return;
    }
    setSelectedUnitId(unit?.id ?? null);
    setStatus(unit ? "Unidad seleccionada" : "Celda vacía");
  }

  function handleUnitClick(unit: UnitData) {
    if (isBattleStarted) {
      setUnitModalId(null);
      if (unit.team !== battleTurnTeam) {
        if (battlePhase === "attack") {
          handleBattleAttackTargetClick(unit);
          return;
        }

        setSelectedUnitId(null);
        clearMovementRoute();
        clearAttackTargeting();
        setStatus("No puedes interactuar con el bando que no tiene el turno");
        return;
      }

      setSelectedUnitId(unit.id);
      if (battlePhase === "attack") {
        clearMovementRoute();
        setAttackingUnitId(unit.id);
        const pendingAttack = pendingAttackTargets.find((currentAttack) => currentAttack.attackerId === unit.id);
        setAttackTargetUnitId(null);
        setStatus(
          pendingAttack
            ? "Ataque preparado para esta unidad"
            : attackedUnitIds.includes(unit.id)
              ? "Esa unidad ya ha atacado en este turno"
              : "Unidad lista para atacar",
        );
        return;
      }

      if (movedUnitIds.includes(unit.id)) {
        clearMovementRoute();
        setStatus("Esa unidad ya ha movido en este turno");
        return;
      }

      if (movingUnitId !== unit.id) clearMovementRoute();
      setStatus("Unidad seleccionada");
      return;
    }

    setSelectedUnitId(unit.id);
    setUnitModalId(unit.id);
    setStatus("Unidad seleccionada");
  }

  function handleBattleAttackTargetClick(unit: UnitData) {
    const attacker =
      attackingUnit?.team === battleTurnTeam
        ? attackingUnit
        : selectedUnit?.team === battleTurnTeam
          ? selectedUnit
          : null;

    if (!attacker) {
      setStatus("Selecciona una unidad antes de marcar objetivo");
      return;
    }

    if (attackedUnitIds.includes(attacker.id)) {
      setAttackTargetUnitId(null);
      setStatus("Esa unidad ya ha atacado en este turno");
      return;
    }

    const contribution = getAttackContributions([attacker], unit)[0];
    if (!contribution) {
      setAttackTargetUnitId(null);
      setStatus("Objetivo fuera de alcance");
      return;
    }

    setSelectedUnitId(attacker.id);
    setAttackingUnitId(attacker.id);
    setAttackTargetUnitId(null);
    setPendingAttackTargets((previous) => [
      ...previous.filter((pendingAttack) => pendingAttack.attackerId !== attacker.id),
      { attackerId: attacker.id, targetId: unit.id },
    ]);
    setStatus("Ataque preparado para esta unidad");
  }

  function executePendingAttacks(): AttackResolutionResult | null {
    if (!isBattleStarted || isMovementAnimating || battlePhase !== "attack") return null;

    if (pendingAttackTargets.length === 0) {
      setStatus("Selecciona un objetivo antes de atacar");
      return null;
    }

    return attackPendingTargets();
  }

  async function handleAttackPhaseAction() {
    if (pendingAttackTargets.length > 0) {
      const attackResult = executePendingAttacks();
      if (attackResult) await finishAttackTurn(attackResult);
      return;
    }

    await finishAttackPhase();
  }

  function startSelectedUnitMovement() {
    if (!selectedUnit || !isBattleStarted || isMovementAnimating || battlePhase !== "movement") return;

    if (selectedUnit.team !== battleTurnTeam) {
      clearMovementRoute();
      setStatus("Solo puede mover el bando activo");
      return;
    }

    if (movedUnitIds.includes(selectedUnit.id)) {
      clearMovementRoute();
      setStatus("Esa unidad ya ha movido en este turno");
      return;
    }

    setMovingUnitId(selectedUnit.id);
    setMovementPath([]);
    setMovementCursorCell(null);
    setStatus("Marca la ruta con click izquierdo. Click derecho para confirmar.");
  }

  function triggerAttackParticleEffects(contributions: GroupAttackContribution[], target: UnitData) {
    const effects = createAttackParticleEffects(contributions, target, grid);
    if (effects.length === 0) return;

    const effectIds = new Set(effects.map((effect) => effect.id));
    setAttackParticleEffects((previous) => [...previous, ...effects]);

    const timeoutId = window.setTimeout(() => {
      setAttackParticleEffects((previous) => previous.filter((effect) => !effectIds.has(effect.id)));
      attackEffectTimeoutsRef.current = attackEffectTimeoutsRef.current.filter((id) => id !== timeoutId);
    }, ATTACK_EFFECT_DURATION_MS);
    attackEffectTimeoutsRef.current.push(timeoutId);
  }

  function attackPendingTargets(): AttackResolutionResult | null {
    const contributions = pendingAttackTargets.flatMap((pendingAttack) => {
      const attacker = boardUnits.find((unit) => unit.id === pendingAttack.attackerId);
      const target = boardUnits.find((unit) => unit.id === pendingAttack.targetId);
      if (!attacker || !target || attackedUnitIds.includes(attacker.id)) return [];

      return getAttackContributions([attacker], target).map((contribution) => ({
        ...contribution,
        damage: rollAttackDamage(contribution.unit, contribution.range),
        target,
      }));
    });
    if (contributions.length === 0) {
      setStatus("Ninguna unidad disponible tiene ese objetivo a alcance");
      return null;
    }

    const attacksByTarget = new Map<string, { target: UnitData; contributions: GroupAttackContribution[] }>();
    contributions.forEach(({ target, ...contribution }) => {
      const attackGroup = attacksByTarget.get(target.id);
      if (attackGroup) {
        attackGroup.contributions.push(contribution);
      } else {
        attacksByTarget.set(target.id, { target, contributions: [contribution] });
      }
    });

    let nextBoardUnits = boardUnits;
    const destroyedTargetIds = new Set<string>();
    const destroyedUnits: UnitData[] = [];
    const targetResults: AttackTargetResult[] = [];
    let totalDamage = 0;
    let totalAttacks = 0;

    attacksByTarget.forEach(({ target, contributions: targetContributions }, targetId) => {
      const currentTarget = nextBoardUnits.find((unit) => unit.id === targetId);
      if (!currentTarget) return;

      const damage = targetContributions.reduce((total, contribution) => total + contribution.damage, 0);
      totalDamage += damage;
      totalAttacks += targetContributions.length;
      triggerAttackParticleEffects(targetContributions, target);

      const damagedTarget = applyDamageToUnit(currentTarget, damage);
      const wasDestroyed = getUnitLife(damagedTarget) <= 0;
      if (wasDestroyed) {
        destroyedTargetIds.add(targetId);
        destroyedUnits.push(currentTarget);
      }
      targetResults.push({
        targetId,
        targetTeam: currentTarget.team,
        damage,
        wasDestroyed,
      });

      nextBoardUnits = nextBoardUnits.flatMap((unit) => {
        if (unit.id !== targetId) return [unit];
        return wasDestroyed ? [] : [damagedTarget];
      });
    });

    const attackerIds = contributions.map((contribution) => contribution.unit.id);
    const uniqueAttackerIds = new Set(attackerIds);
    const rangedAttackerIds = new Set(
      contributions.filter((contribution) => contribution.range === "ranged").map((contribution) => contribution.unit.id),
    );
    nextBoardUnits = nextBoardUnits.map((unit) =>
      uniqueAttackerIds.has(unit.id)
        ? {
            ...unit,
            currentStamina: subtractUnitStamina(unit, STAMINA_ATTACK_COST),
            currentAmmo: rangedAttackerIds.has(unit.id) ? subtractUnitAmmo(unit, 1) : unit.currentAmmo,
          }
        : unit,
    );
    const defeatedTeam = getDefeatedTeam(nextBoardUnits);

    setBoardUnits(nextBoardUnits);

    setAttackedUnitIds((previous) => {
      const remainingIds = previous.filter((unitId) => !destroyedTargetIds.has(unitId));
      return [...new Set([...remainingIds, ...attackerIds])];
    });
    setSelectedUnitId((currentId) => (currentId && destroyedTargetIds.has(currentId) ? null : currentId));
    setPendingMovementRoutes((previous) => previous.filter((route) => !destroyedTargetIds.has(route.unitId)));
    setMovedUnitIds((previous) => previous.filter((unitId) => !destroyedTargetIds.has(unitId)));
    setPendingAttackTargets([]);
    const damage = totalDamage;
    const wasDestroyed = destroyedTargetIds.size > 0;
    clearAttackTargeting();
    const attackDescription = wasDestroyed
      ? `Unidad eliminada por ${damage} de daño combinado`
      : `${damage} de daño combinado aplicado por ${contributions.length} unidades`;
    setStatus(attackDescription);
    addLogEntry("attack", attackDescription, battleTurnTeam, "attack", battleTurnNumber);
    if (defeatedTeam) {
      return {
        nextBoardUnits,
        destroyedUnits,
        targetResults,
        defeatedTeam,
        attackerIds: [...uniqueAttackerIds],
      };
    }

    return {
      nextBoardUnits,
      destroyedUnits,
      targetResults,
      defeatedTeam: null,
      attackerIds: [...uniqueAttackerIds],
    };
  }

  function attackTargetUnit(attacker: UnitData, target: UnitData) {
    if (attacker.layer !== target.layer) {
      setStatus("Objetivo fuera de la capa de ataque");
      return;
    }

    const attackSummary = summarizeTokens(attacker.tokens, "TODOS");
    if (attackedUnitIds.includes(attacker.id)) {
      setStatus("Esa unidad ya ha atacado en este turno");
      return;
    }

    const attackRange = getTargetAttackRange(attacker, target, attackSummary);
    if (!attackRange) {
      setStatus("Objetivo fuera de alcance");
      return;
    }

    const damage = rollAttackDamage(attacker, attackRange);
    if (damage <= 0) {
      setStatus("El ataque no ha acertado");
      setAttackedUnitIds((previous) => (previous.includes(attacker.id) ? previous : [...previous, attacker.id]));
      setSelectedUnitId(attacker.id);
      clearAttackTargeting();
      return;
    }

    const damagedTarget = applyDamageToUnit(target, damage);
    const wasDestroyed = getUnitLife(damagedTarget) <= 0;
    const nextBoardUnits = boardUnits.flatMap((unit) => {
      if (unit.id !== target.id) return [unit];
      return wasDestroyed ? [] : [damagedTarget];
    });
    const defeatedTeam = getDefeatedTeam(nextBoardUnits);
    triggerAttackParticleEffects([{ unit: attacker, range: attackRange, damage }], target);

    setBoardUnits(nextBoardUnits);

    if (wasDestroyed) {
      if (selectedUnitId === target.id) setSelectedUnitId(null);
      setPendingMovementRoutes((previous) => previous.filter((route) => route.unitId !== target.id));
      setMovedUnitIds((previous) => previous.filter((unitId) => unitId !== target.id));
      setAttackTargetUnitId(null);
      setAttackedUnitIds((previous) => {
        const remainingIds = previous.filter((unitId) => unitId !== target.id);
        return remainingIds.includes(attacker.id) ? remainingIds : [...remainingIds, attacker.id];
      });
      setStatus(`Unidad eliminada por ${damage} de daño`);
      addLogEntry("attack", `Unidad eliminada por ${damage} de daño`, battleTurnTeam, "attack", battleTurnNumber);
      if (defeatedTeam) {
        declareVictory(getOpposingTeam(defeatedTeam), defeatedTeam, "elimination");
      }
      return;
    }

    const singleAttackDesc = `${damage} de daño ${attackRange === "melee" ? "cercano" : "a distancia"} aplicado`;
    setStatus(singleAttackDesc);
    addLogEntry("attack", singleAttackDesc, battleTurnTeam, "attack", battleTurnNumber);
    setAttackedUnitIds((previous) => (previous.includes(attacker.id) ? previous : [...previous, attacker.id]));
    setSelectedUnitId(attacker.id);
    clearAttackTargeting();
    if (defeatedTeam) {
      declareVictory(getOpposingTeam(defeatedTeam), defeatedTeam, "elimination");
    }
  }

  async function finishAttackPhase() {
    if (!isBattleStarted || isMovementAnimating) return;
    await finishAttackTurn({
      nextBoardUnits: boardUnits,
      destroyedUnits: [],
      targetResults: [],
      defeatedTeam: null,
      attackerIds: [],
    });
  }

  async function finishAttackTurn(attackResult: AttackResolutionResult) {
    if (victoryState) return;

    const unitsBeforeAttack = boardUnits;
    const moraleResult = applyAutomaticMorale(attackResult);
    setAppliedTeamMoraleLossThresholds(moraleResult.appliedTeamThresholds);

    const routedUnits = await routeMoraleBrokenUnits(moraleResult.units);
    const finalUnits = recoverRestingUnitStamina(
      routedUnits,
      unitsBeforeAttack,
      attackResult.attackerIds,
      movedUnitIds,
      attackedUnitIds,
      battleTurnTeam,
    );
    setBoardUnits(finalUnits);
    if (attackResult.targetResults.length > 0) {
      window.alert(formatAttackDebugLog(unitsBeforeAttack, attackResult, moraleResult, finalUnits));
    }

    if (attackResult.defeatedTeam) {
      declareVictory(getOpposingTeam(attackResult.defeatedTeam), attackResult.defeatedTeam, "elimination");
      return;
    }

    passBattleTurn();
  }

  function applyAutomaticMorale(attackResult: AttackResolutionResult): MoraleResolutionResult {
    const activeTeam = battleTurnTeam;
    const opposingTeam = getOpposingTeam(activeTeam);
    const livingTeamCounts = getTeamLivingTokenCounts(attackResult.nextBoardUnits);
    const moraleBonuses = new Map<string, number>();
    const moralePenalties = new Map<string, number>();
    const moraleReasons = new Map<string, MoraleReasonLog[]>();
    const nextAppliedTeamThresholds: Record<Team, number[]> = {
      blue: [...appliedTeamMoraleLossThresholds.blue],
      green: [...appliedTeamMoraleLossThresholds.green],
    };

    attackResult.nextBoardUnits.forEach((unit) => {
      const livingTokens = getLivingTokenCount(unit);
      const initialTokens = Math.max(1, unit.initialTokenCount || unit.tokens.length || 1);
      const lostPercent = ((initialTokens - livingTokens) / initialTokens) * 100;
      const appliedThresholds = unit.appliedMoraleLossThresholds ?? [];
      const newUnitPenalties = UNIT_MORALE_LOSS_RULES.filter(
        (rule) => lostPercent >= rule.threshold && !appliedThresholds.includes(rule.threshold),
      );
      const penalty = Math.max(0, ...newUnitPenalties.map((rule) => rule.penalty));
      if (penalty > 0) {
        const rule = newUnitPenalties.find((currentRule) => currentRule.penalty === penalty);
        addMoralePenalty(moralePenalties, unit.id, penalty);
        if (rule) addMoraleReason(moraleReasons, unit.id, -rule.penalty, `Unidad pierde ${rule.threshold}% de tokens: -${rule.penalty}%`);
      }
    });

    teams.forEach((team) => {
      const initialTokens = Math.max(1, battleInitialTeamTokenCounts[team] || livingTeamCounts[team] || 1);
      const lostPercent = ((initialTokens - livingTeamCounts[team]) / initialTokens) * 100;
      const newTeamPenalties = TEAM_MORALE_LOSS_RULES.filter(
        (rule) => lostPercent >= rule.threshold && !nextAppliedTeamThresholds[team].includes(rule.threshold),
      );
      const penalty = Math.max(0, ...newTeamPenalties.map((rule) => rule.penalty));
      if (penalty <= 0) return;
      const appliedRule = newTeamPenalties.find((rule) => rule.penalty === penalty);

      nextAppliedTeamThresholds[team] = [
        ...nextAppliedTeamThresholds[team],
        ...newTeamPenalties.map((rule) => rule.threshold),
      ];
      attackResult.nextBoardUnits
        .filter((unit) => unit.team === team)
        .forEach((unit) => {
          addMoralePenalty(moralePenalties, unit.id, penalty);
          if (appliedRule) {
            addMoraleReason(
              moraleReasons,
              unit.id,
              -appliedRule.penalty,
              `Ejercito ${formatTeam(team)} pierde ${appliedRule.threshold}% de tropas: -${appliedRule.penalty}%`,
            );
          }
        });
    });

    if (livingTeamCounts[activeTeam] > livingTeamCounts[opposingTeam]) {
      attackResult.nextBoardUnits.forEach((unit) => {
        const delta = unit.team === activeTeam ? MORALE_NUMERICAL_SUPERIORITY_BONUS : -MORALE_NUMERICAL_SUPERIORITY_BONUS;
        if (delta > 0) {
          addMoraleBonus(moraleBonuses, unit.id, delta);
        } else {
          addMoralePenalty(moralePenalties, unit.id, Math.abs(delta));
        }
        addMoraleReason(
          moraleReasons,
          unit.id,
          delta,
          unit.team === activeTeam
            ? `Superioridad numerica del equipo propio: +${MORALE_NUMERICAL_SUPERIORITY_BONUS}%`
            : `Superioridad numerica del enemigo: -${MORALE_NUMERICAL_SUPERIORITY_BONUS}%`,
        );
      });
    }

    attackResult.destroyedUnits.forEach((destroyedUnit) => {
      const winnerTeam = getOpposingTeam(destroyedUnit.team);
      attackResult.nextBoardUnits.forEach((unit) => {
        const delta = unit.team === winnerTeam ? MORALE_ENEMY_DESTROYED_BONUS : -MORALE_ENEMY_DESTROYED_BONUS;
        if (delta > 0) {
          addMoraleBonus(moraleBonuses, unit.id, delta);
        } else {
          addMoralePenalty(moralePenalties, unit.id, Math.abs(delta));
        }
        addMoraleReason(
          moraleReasons,
          unit.id,
          delta,
          unit.team === winnerTeam
            ? `Unidad enemiga destruida (${formatUnitLabel(destroyedUnit)}): +${MORALE_ENEMY_DESTROYED_BONUS}%`
            : `Unidad propia destruida (${formatUnitLabel(destroyedUnit)}): -${MORALE_ENEMY_DESTROYED_BONUS}%`,
        );
      });
    });

    const moraleChanges: MoraleChangeLog[] = [];
    const units = attackResult.nextBoardUnits.map((unit) => {
      const livingTokens = getLivingTokenCount(unit);
      const initialTokens = Math.max(1, unit.initialTokenCount || unit.tokens.length || 1);
      const lostPercent = ((initialTokens - livingTokens) / initialTokens) * 100;
      const appliedThresholds = unit.appliedMoraleLossThresholds ?? [];
      const appliedMoraleLossThresholds = [
        ...appliedThresholds,
        ...UNIT_MORALE_LOSS_RULES.filter(
          (rule) => lostPercent >= rule.threshold && !appliedThresholds.includes(rule.threshold),
        ).map((rule) => rule.threshold),
      ];
      const previousMorale = clamp(unit.morale ?? 100, 0, 100);
      const appliedBonus = moraleBonuses.get(unit.id) ?? 0;
      const appliedPenalty = moralePenalties.get(unit.id) ?? 0;
      const moraleDelta = appliedBonus - appliedPenalty;
      const morale = clampInteger(previousMorale + moraleDelta, 0, 100, previousMorale);
      if (morale !== previousMorale) {
        moraleChanges.push({
          unitId: unit.id,
          team: unit.team,
          previousMorale,
          nextMorale: morale,
          reasons: getAppliedMoraleReasons(moraleReasons.get(unit.id) ?? [], appliedBonus, appliedPenalty),
        });
      }

      return {
        ...unit,
        morale,
        appliedMoraleLossThresholds,
        moraleRouted: morale > 0 ? false : unit.moraleRouted && previousMorale <= 0,
      };
    });

    return { units, appliedTeamThresholds: nextAppliedTeamThresholds, moraleChanges };
  }

  async function routeMoraleBrokenUnits(units: UnitData[]) {
    const brokenUnits = units.filter((unit) => unit.morale <= 0 && !unit.moraleRouted);
    if (brokenUnits.length === 0) return units;

    let plannedUnits = units;
    const routes: PendingMovementRoute[] = [];

    brokenUnits.forEach((unit) => {
      const currentUnit = plannedUnits.find((item) => item.id === unit.id);
      if (!currentUnit) return;

      const route = getNearestWallRoute(currentUnit, grid, plannedUnits);
      if (route.length > 1) {
        routes.push({ unitId: currentUnit.id, points: route });
        const destination = route[route.length - 1];
        plannedUnits = plannedUnits.map((item) =>
          item.id === currentUnit.id
            ? { ...item, originCellX: destination.x, originCellY: destination.y, moraleRouted: true }
            : item,
        );
      } else {
        plannedUnits = plannedUnits.map((item) => (item.id === currentUnit.id ? { ...item, moraleRouted: true } : item));
      }
    });

    if (routes.length === 0) {
      setStatus("Unidades con moral rota sin ruta de retirada");
      return plannedUnits;
    }

    setBoardUnits(units);
    setIsMovementAnimating(true);
    setStatus("La moral de una unidad se ha roto. Retirada a la pared mas cercana.");
    await Promise.all(routes.map((route) => animateUnitRoute(route)));
    setMovementAnimationOffsets({});
    setMovementAnimationCells({});
    setIsMovementAnimating(false);

    return plannedUnits;
  }

  function addMovementWaypoint(cell: Point) {
    if (!movingUnit) return;

    const route = getMovementRoute(movingUnit, movementPath, cell, grid, boardUnits);
    const previewSegment = route.segments.find((segment) => segment.isPreview);
    setMovementCursorCell(cell);

    if (!previewSegment || !previewSegment.isValid) {
      setStatus("Ruta bloqueada: esa posicion no es valida para la unidad");
      return;
    }

    setMovementPath((currentPath) => [...currentPath, cell]);
    setMovementCursorCell(null);
    setStatus("Punto de movimiento anadido");
  }

  function queueMovementRoute() {
    if (!movingUnit || isMovementAnimating) return;

    if (movementPath.length === 0) {
      setStatus("Marca al menos un punto de movimiento antes de confirmar");
      return;
    }

    const route = getMovementRoute(movingUnit, movementPath, null, grid, boardUnits);
    if (!route.isValid) {
      setStatus("No se puede confirmar una ruta bloqueada");
      return;
    }

    const destination = movementPath[movementPath.length - 1];
    const destinationUnit = { ...movingUnit, originCellX: destination.x, originCellY: destination.y };
    const unitsWithPendingDestinations = getUnitsWithPendingDestinations(
      boardUnits,
      pendingMovementRoutes,
      movingUnit.id,
    );
    if (!canPlaceUnit(destinationUnit, grid, unitsWithPendingDestinations, movingUnit.id)) {
      setStatus("La posicion final ya no es valida");
      return;
    }

    setPendingMovementRoutes((previous) => [
      ...previous.filter((pendingRoute) => pendingRoute.unitId !== movingUnit.id),
      { unitId: movingUnit.id, points: route.points },
    ]);
    setMovedUnitIds((previous) => (previous.includes(movingUnit.id) ? previous : [...previous, movingUnit.id]));
    setSelectedUnitId(movingUnit.id);
    clearMovementRoute();
    setStatus("Ruta de movimiento preparada");
  }

  async function finalizeMovementRoutes() {
    if (battlePhase !== "movement") return;
    if (isMovementAnimating) return;
    if (pendingMovementRoutes.length === 0) {
      setBattlePhase("attack");
      clearMovementRoute();
      setStatus(`Fase de ataque del bando ${formatTeam(battleTurnTeam)}`);
      addLogEntry("movement", "Sin movimientos", battleTurnTeam, "movement", battleTurnNumber);
      return;
    }

    const routesToMove = pendingMovementRoutes.filter((route) =>
      boardUnits.some((unit) => unit.id === route.unitId && unit.team === battleTurnTeam),
    );
    if (routesToMove.length === 0) {
      setBattlePhase("attack");
      clearMovementRoute();
      setStatus(`Fase de ataque del bando ${formatTeam(battleTurnTeam)}`);
      return;
    }

    setIsMovementAnimating(true);
    clearMovementRoute();
    setStatus("Ejecutando movimientos");

    await Promise.all(routesToMove.map((route) => animateUnitRoute(route)));

    setBoardUnits((previous) =>
      previous.map((unit) => {
        const route = routesToMove.find((currentRoute) => currentRoute.unitId === unit.id);
        const destination = route?.points[route.points.length - 1];
        if (!route || !destination) return unit;

        return {
          ...unit,
          originCellX: destination.x,
          originCellY: destination.y,
          currentStamina: subtractUnitStamina(unit, getRouteCellDistance(route.points) * STAMINA_MOVEMENT_COST_PER_CELL),
        };
      }),
    );
    setMovementAnimationOffsets({});
    setMovementAnimationCells({});
    setPendingMovementRoutes((previous) =>
      previous.filter((route) => !routesToMove.some((movedRoute) => movedRoute.unitId === route.unitId)),
    );
    setIsMovementAnimating(false);
    setBattlePhase("attack");
    setStatus(`Fase de ataque del bando ${formatTeam(battleTurnTeam)}`);
    addLogEntry("movement", `${routesToMove.length} ${routesToMove.length === 1 ? "unidad movida" : "unidades movidas"}`, battleTurnTeam, "movement", battleTurnNumber);
  }

  function animateUnitRoute(route: PendingMovementRoute) {
    return route.points.slice(1).reduce<Promise<void>>(
      (sequence, targetPoint, index) =>
        sequence.then(() => animateUnitSegment(route.unitId, route.points[0], route.points[index], targetPoint)),
      Promise.resolve(),
    );
  }

  function animateUnitSegment(unitId: string, routeOrigin: Point, start: Point, end: Point) {
    const cells = Math.max(1, distanceInCells(start, end));
    const duration = Math.max(MIN_MOVEMENT_ANIMATION_MS, cells * MOVEMENT_ANIMATION_MS_PER_CELL);

    return new Promise<void>((resolve) => {
      const startTime = performance.now();

      function step(timestamp: number) {
        const progress = clamp((timestamp - startTime) / duration, 0, 1);
        const easedProgress = easeInOut(progress);
        const currentCell = {
          x: start.x + (end.x - start.x) * easedProgress,
          y: start.y + (end.y - start.y) * easedProgress,
        };
        const currentOrigin = {
          x: clampInteger(Math.round(currentCell.x), 0, grid.width - 1, start.x),
          y: clampInteger(Math.round(currentCell.y), 0, grid.height - 1, start.y),
        };

        setMovementAnimationOffsets((previous) => ({
          ...previous,
          [unitId]: {
            x: (currentCell.x - routeOrigin.x) * CELL_SIZE,
            y: -(currentCell.y - routeOrigin.y) * CELL_SIZE,
          },
        }));
        setMovementAnimationCells((previous) =>
          arePointsEqual(previous[unitId], currentOrigin) ? previous : { ...previous, [unitId]: currentOrigin },
        );

        if (progress < 1) {
          window.requestAnimationFrame(step);
          return;
        }

        resolve();
      }

      window.requestAnimationFrame(step);
    });
  }

  function getDragPreview() {
    if (!dragPayload || !dragTargetCell) return null;

    if (dragPayload.kind === "token") {
      const token = tokens.find((item) => item.id === dragPayload.tokenId);
      if (!token) return null;
      const maxAmmo = getBaseAmmoForTokens([token]);

      const targetUnit = findUnitAt(boardUnits, dragTargetCell, currentLayer);
      if (targetUnit) {
        return {
          type: "targetUnit" as const,
          unit: targetUnit,
          canPlace: targetUnit.tokens.length < maxTokensForUnit(targetUnit),
        };
      }

      const unit: UnitData = {
        id: "token-preview",
        team: currentTeam,
        layer: currentLayer,
        originCellX: dragTargetCell.x,
        originCellY: dragTargetCell.y,
        sizeX: 1,
        sizeY: 1,
        tokens: [token],
        morale: 100,
        initialTokenCount: 1,
        appliedMoraleLossThresholds: [],
        moraleRouted: false,
        maxStamina: DEFAULT_UNIT_STAMINA,
        currentStamina: DEFAULT_UNIT_STAMINA,
        maxAmmo,
        currentAmmo: maxAmmo,
      };

      return {
        type: "unit" as const,
        unit,
        canPlace: canPlaceUnit(unit, grid, boardUnits),
      };
    }

    if (dragPayload.kind === "savedUnit") {
      const savedUnit = savedUnits.find((item) => item.id === dragPayload.unitId);
      if (!savedUnit) return null;
      const origin = getClampedUnitOrigin(savedUnit, dragTargetCell, grid);
      const maxAmmo = getBaseAmmoForTokens(savedUnit.tokens);

      const unit: UnitData = {
        ...savedUnit,
        team: currentTeam,
        layer: currentLayer,
        originCellX: origin.x,
        originCellY: origin.y,
        morale: 100,
        initialTokenCount: savedUnit.tokens.length,
        appliedMoraleLossThresholds: [],
        moraleRouted: false,
        maxStamina: DEFAULT_UNIT_STAMINA,
        currentStamina: DEFAULT_UNIT_STAMINA,
        maxAmmo,
        currentAmmo: maxAmmo,
      };

      return {
        type: "unit" as const,
        unit,
        canPlace: canPlaceUnit(unit, grid, boardUnits),
      };
    }

    const boardUnit = boardUnits.find((item) => item.id === dragPayload.unitId);
    if (!boardUnit) return null;
    const origin = getClampedUnitOrigin(boardUnit, dragTargetCell, grid);

    const unit = {
      ...boardUnit,
      originCellX: origin.x,
      originCellY: origin.y,
    };

    return {
      type: "unit" as const,
      unit,
      canPlace: canPlaceUnit(unit, grid, boardUnits, boardUnit.id),
    };
  }

  function placeToken(token: TokenData, cell: Point) {
    const targetUnit = findUnitAt(boardUnits, cell, currentLayer);

    if (targetUnit) {
      addTokenToUnit(targetUnit.id, token);
      return;
    }

    const newUnit = createUnitFromToken(token, cell, currentLayer, currentTeam);
    if (!canPlaceUnit(newUnit, grid, boardUnits)) {
      setStatus("No se puede crear una unidad en esa celda");
      return;
    }

    setBoardUnits((previous) => [...previous, newUnit]);
    setSelectedUnitId(newUnit.id);
    setStatus("Token colocado como nueva unidad");
  }

  function addTokenToUnit(unitId: string, token: TokenData) {
    let wasAdded = false;

    setBoardUnits((previous) =>
      previous.map((unit) => {
        if (unit.id !== unitId) return unit;
        if (unit.tokens.length >= maxTokensForUnit(unit)) return unit;

        wasAdded = true;
        const ammoToAdd = getBaseAmmoForTokens([token]);
        return {
          ...unit,
          tokens: [...unit.tokens, cloneToken(token)],
          maxAmmo: (unit.maxAmmo ?? getBaseAmmoForTokens(unit.tokens)) + ammoToAdd,
          currentAmmo: (unit.currentAmmo ?? unit.maxAmmo ?? getBaseAmmoForTokens(unit.tokens)) + ammoToAdd,
        };
      }),
    );

    setSelectedUnitId(unitId);
    setStatus(wasAdded ? "Token añadido a la unidad" : "La unidad está llena");
  }

  function placeSavedUnit(unit: SavedUnitData, cell: Point) {
    const origin = getClampedUnitOrigin(unit, cell, grid);
    const newUnit = cloneUnitForBoard(unit, origin, currentLayer, currentTeam);
    if (!canPlaceUnit(newUnit, grid, boardUnits)) {
      setStatus("No se puede colocar esa unidad ahí");
      return;
    }

    setBoardUnits((previous) => [...previous, newUnit]);
    setSelectedUnitId(newUnit.id);
    setStatus("Unidad colocada");
  }

  function moveUnit(unitId: string, cell: Point) {
    const unit = boardUnits.find((item) => item.id === unitId);
    if (!unit) return;

    const origin = getClampedUnitOrigin(unit, cell, grid);
    const movedUnit = { ...unit, originCellX: origin.x, originCellY: origin.y };
    if (!canPlaceUnit(movedUnit, grid, boardUnits, unitId)) {
      setStatus("La unidad no cabe en esa posición");
      return;
    }

    setBoardUnits((previous) => previous.map((item) => (item.id === unitId ? movedUnit : item)));
    clearMovementRoute();
    setSelectedUnitId(unitId);
    setStatus("Unidad movida");
  }

  function startUnitResize(event: React.MouseEvent<HTMLButtonElement>, unit: UnitData) {
    if (isBattleStarted) return;
    if (event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();

    setSelectedUnitId(unit.id);
    setUnitModalId(null);
    setDragPayload(null);
    setResizeDrag({ unitId: unit.id });
    resizeUnitFromPointer(unit.id, event.clientX, event.clientY);
  }

  function resizeUnitFromPointer(unitId: string, clientX: number, clientY: number) {
    const unit = boardUnits.find((item) => item.id === unitId);
    const board = gridBoardRef.current;
    if (!unit || !board) return;

    const pointer = getBoardPointerFromClient(board, clientX, clientY, grid);
    if (!pointer) return;

    const anchorX = unit.originCellX * CELL_SIZE;
    const anchorY = (grid.height - unit.originCellY) * CELL_SIZE;
    const maxSizeX = grid.width - unit.originCellX;
    const maxSizeY = grid.height - unit.originCellY;
    const sizeX = clamp(Math.ceil((pointer.position.x - anchorX) / CELL_SIZE), 1, maxSizeX);
    const sizeY = clamp(Math.ceil((anchorY - pointer.position.y) / CELL_SIZE), 1, maxSizeY);

    if (sizeX === unit.sizeX && sizeY === unit.sizeY) return;
    resizeUnit(unitId, sizeX, sizeY);
  }

  function resizeUnit(unitId: string, sizeX: number, sizeY: number) {
    const unitToResize = boardUnits.find((unit) => unit.id === unitId);
    if (!unitToResize) return;

    const resizedUnit = { ...unitToResize, sizeX, sizeY };
    if (sizeX * sizeY > MAX_UNIT_BLOCKS) {
      setStatus(`Una unidad puede ocupar como máximo ${MAX_UNIT_BLOCKS} bloques`);
      return;
    }

    if (unitToResize.tokens.length > maxTokensForUnit(resizedUnit)) {
      setStatus("Reducción bloqueada: borra tokens antes de usar ese tamaño");
      return;
    }

    if (!canPlaceUnit(resizedUnit, grid, boardUnits, unitToResize.id)) {
      setStatus("La unidad no cabe con ese tamaño");
      return;
    }

    setBoardUnits((previous) => previous.map((unit) => (unit.id === unitToResize.id ? resizedUnit : unit)));
    setSelectedUnitId(unitToResize.id);
    setStatus("Tamaño actualizado");
  }

  function saveSelectedUnit(asCopy = false) {
    if (!selectedUnit) return;

    const unitToSave: SavedUnitData = {
      id: asCopy ? createId() : selectedUnit.id,
      sizeX: selectedUnit.sizeX,
      sizeY: selectedUnit.sizeY,
      tokens: selectedUnit.tokens.map(cloneToken),
    };

    setSavedUnits((previous) => {
      const existingIndex = previous.findIndex((unit) => unit.id === unitToSave.id);
      if (existingIndex < 0) return [...previous, unitToSave];

      return previous.map((unit, index) => (index === existingIndex ? unitToSave : unit));
    });
    setStatus(asCopy ? "Unidad guardada como copia" : "Unidad guardada");
  }

  function removeSelectedUnit() {
    if (!selectedUnit) return;
    setBoardUnits((previous) => previous.filter((unit) => unit.id !== selectedUnit.id));
    setPendingMovementRoutes((previous) => previous.filter((route) => route.unitId !== selectedUnit.id));
    setMovementAnimationOffsets((previous) => {
      const next = { ...previous };
      delete next[selectedUnit.id];
      return next;
    });
    setMovementAnimationCells((previous) => {
      const next = { ...previous };
      delete next[selectedUnit.id];
      return next;
    });
    setSelectedUnitId(null);
    clearMovementRoute();
    setUnitModalId(null);
    setMoraleModalUnitId(null);
    setResizeDrag(null);
    setStatus("Unidad eliminada del tablero");
  }

  function updateSelectedUnitTeam(team: Team) {
    if (!selectedUnit) return;

    setBoardUnits((previous) => previous.map((unit) => (unit.id === selectedUnit.id ? { ...unit, team } : unit)));
    setCurrentTeam(team);
    setStatus(`Unidad asignada al bando ${formatTeam(team)}`);
  }

  function updateSelectedUnitMaxStamina(value: string) {
    if (!selectedUnit) return;

    const maxStamina = Math.max(1, Number.parseFloat(value) || DEFAULT_UNIT_STAMINA);
    setBoardUnits((previous) =>
      previous.map((unit) =>
        unit.id === selectedUnit.id
          ? {
              ...unit,
              maxStamina,
              currentStamina: clampUnitStamina(unit.currentStamina, { maxStamina }),
            }
          : unit,
      ),
    );
    setStatus("Estamina maxima actualizada");
  }

  function updateSelectedUnitCurrentStamina(value: string) {
    if (!selectedUnit) return;

    const currentStamina = clampUnitStamina(Number.parseFloat(value), selectedUnit);
    setBoardUnits((previous) =>
      previous.map((unit) => (unit.id === selectedUnit.id ? { ...unit, currentStamina } : unit)),
    );
    setStatus("Estamina actualizada");
  }

  function updateSelectedUnitCurrentAmmo(value: string) {
    if (!selectedUnit) return;

    const currentAmmo = clampUnitAmmo(Number.parseFloat(value), selectedUnit);
    setBoardUnits((previous) =>
      previous.map((unit) => (unit.id === selectedUnit.id ? { ...unit, currentAmmo } : unit)),
    );
    setStatus("Municion actualizada");
  }

  function setUnitAmmoToOneForTest(unitId: string) {
    setBoardUnits((previous) =>
      previous.map((unit) =>
        unit.id === unitId && unit.maxAmmo > 0
          ? {
              ...unit,
              currentAmmo: clampUnitAmmo(1, unit),
            }
          : unit,
      ),
    );
    setStatus("Municion de test aplicada");
  }

  function openMoraleEditor(unit: UnitData) {
    setMoraleModalUnitId(unit.id);
    setMoraleDraft(String(clampInteger(unit.morale ?? 100, 0, 100, 100)));
  }

  function saveMoraleDraft() {
    if (!moraleModalUnit) return;

    const morale = clampInteger(Number.parseInt(moraleDraft, 10), 0, 100, moraleModalUnit.morale ?? 100);
    setBoardUnits((previous) =>
      previous.map((unit) =>
        unit.id === moraleModalUnit.id
          ? {
              ...unit,
              morale,
              moraleRouted: false,
            }
          : unit,
      ),
    );
    setMoraleModalUnitId(null);
    setStatus("Moral actualizada");
  }

  function updateTeamNation(team: Team, nationId: string) {
    const nation = nations.find((item) => item.id === nationId) ?? null;
    const eraId = nation?.eras[0]?.id ?? "";
    setTeamNations((previous) => ({ ...previous, [team]: { nationId, eraId } }));
    const nationName = nations.find((nation) => nation.id === nationId)?.name ?? "";
    setStatus(nationName ? `${formatTeam(team)} usa la nación ${nationName}` : `${formatTeam(team)} sin nación asignada`);
  }

  function updateTeamNationEra(team: Team, eraId: string) {
    setTeamNations((previous) => ({
      ...previous,
      [team]: {
        ...previous[team],
        eraId,
      },
    }));
    setStatus("Época asignada al equipo");
  }

  // Totales actuales de la skin elegida (calculados con los accesorios, no los guardados en la skin).
  function getSkinById(skinId: string) {
    const skin = savedSkins.find((item) => item.id === skinId);
    return skin ? getLiveSkinStats(skin, skinAccessories) : null;
  }

  function createToken() {
    const token = createTokenFromForm(tokenForm, getSkinById(tokenForm.skinId));
    if (!token) {
      setStatus("Revisa los datos del token");
      return;
    }

    setTokens((previous) => [...previous, token]);
    setTokenForm(emptyTokenForm);
    setSelectedTokenId(token.id);
    setIsTokenCreatorOpen(false);
    setRightPanel("tokens");
    setMode("tokens");
    setStatus("Token creado");
  }

  function openNationCreator() {
    setEditingNationId(null);
    setNationForm(createEmptyNationForm());
    setIsNationCreatorOpen(true);
  }

  function openNationEditor(nation: NationData) {
    setEditingNationId(nation.id);
    setNationForm({
      name: nation.name,
      icon: getNationDisplayFlag(nation),
      eras: nation.eras.length > 0 ? nation.eras.map(nationEraToForm) : [createEmptyNationEraForm()],
    });
    setIsNationCreatorOpen(true);
  }

  function saveNation() {
    const nationName = nationForm.name.trim();
    if (!nationName) {
      setStatus("Introduce el nombre de la nación");
      return;
    }

    if (!nationForm.eras.some((era) => era.year.trim())) {
      setStatus("Añade al menos una época a la nación");
      return;
    }

    if (nations.some((nation) => nation.id !== editingNationId && nation.name.toLowerCase() === nationName.toLowerCase())) {
      setStatus("Ya existe una nación con ese nombre");
      return;
    }

    if (editingNationId) {
      setNations((previous) => previous.map((nation) => (nation.id === editingNationId ? buildNationFromForm(nation, nationName, nationForm) : nation)));
      setStatus(`Nación ${nationName} actualizada`);
    } else {
      setNations((previous) => [...previous, buildNationFromForm(null, nationName, nationForm)]);
      setStatus(`Nación ${nationName} creada`);
    }

    setNationForm(createEmptyNationForm());
    setEditingNationId(null);
    setIsNationCreatorOpen(false);
  }

  function deleteNation(nationId: string) {
    const nation = nations.find((item) => item.id === nationId);
    setNations((previous) => previous.filter((item) => item.id !== nationId));
    setTeamNations((previous) => ({
      blue: previous.blue.nationId === nationId ? { nationId: "", eraId: "" } : previous.blue,
      green: previous.green.nationId === nationId ? { nationId: "", eraId: "" } : previous.green,
    }));
    setTokens((previous) =>
      previous.map((token) =>
        token.nationId === nationId ? { ...token, nationId: undefined, nationEraId: undefined } : token,
      ),
    );
    setStatus(nation ? `Nación ${nation.name} eliminada` : "Nación eliminada");
  }

  function updateNationEraFlag(eraId: string, file: File | undefined) {
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      setNationForm((previous) => ({
        ...previous,
        icon: previous.eras[0]?.id === eraId && typeof reader.result === "string" ? reader.result : previous.icon,
        eras: previous.eras.map((era) =>
          era.id === eraId ? { ...era, flag: typeof reader.result === "string" ? reader.result : era.flag } : era,
        ),
      }));
    };
    reader.readAsDataURL(file);
  }

  function updateNationIcon(file: File | undefined) {
    const firstEraId = nationForm.eras[0]?.id;
    if (firstEraId) updateNationEraFlag(firstEraId, file);
  }

  function updateNationEraYear(eraId: string, year: string) {
    setNationForm((previous) => ({
      ...previous,
      eras: previous.eras.map((era) => (era.id === eraId ? { ...era, year } : era)),
    }));
  }

  function addNationEra() {
    setNationForm((previous) => ({
      ...previous,
      eras: [...previous.eras, createEmptyNationEraForm()],
    }));
  }

  function removeNationEra(eraId: string) {
    setNationForm((previous) => ({
      ...previous,
      eras: previous.eras.length > 1 ? previous.eras.filter((era) => era.id !== eraId) : previous.eras,
    }));
  }
  function openTokenEditor(editingState: EditingTokenState) {
    setEditingToken(editingState);
    setUnitModalId(null);
    setSavedUnitModalId(null);
    setEditForm(tokenToForm(editingState.token));
  }

  function saveEditedToken() {
    if (!editingToken) return;

    const nextToken = applyFormToToken(editingToken.token, editForm, getSkinById(editForm.skinId));
    if (!nextToken) {
      setStatus("Revisa los datos del token");
      return;
    }

    if (editingToken.scope === "template") {
      setTokens((previous) => previous.map((token) => (token.id === nextToken.id ? nextToken : token)));
      setBoardUnits((previous) =>
        previous.map((unit) => {
          const nextTokens = unit.tokens.map((token) =>
            token.id === nextToken.id && !token.isEditedInUnit ? cloneToken(nextToken) : token,
          );
          return reconcileUnitAmmo({ ...unit, tokens: nextTokens }, unit.tokens);
        }),
      );
      setStatus("Plantilla actualizada");
    } else if (editingToken.scope === "boardUnit") {
      const unitToken = { ...nextToken, isEditedInUnit: true };
      setBoardUnits((previous) =>
        previous.map((unit) => {
          if (unit.id !== editingToken.unitId) return unit;

          const nextTokens = unit.tokens.map((token, index) => (index === editingToken.tokenIndex ? unitToken : token));
          return reconcileUnitAmmo({ ...unit, tokens: nextTokens }, unit.tokens);
        }),
      );
      setUnitModalId(editingToken.unitId);
      setStatus("Token de unidad colocada actualizado");
    } else if (editingToken.scope === "savedUnit") {
      const unitToken = { ...nextToken, isEditedInUnit: true };
      setSavedUnits((previous) =>
        previous.map((unit) =>
          unit.id === editingToken.unitId
            ? {
                ...unit,
                tokens: unit.tokens.map((token, index) => (index === editingToken.tokenIndex ? unitToken : token)),
              }
            : unit,
        ),
      );
      setSavedUnitModalId(editingToken.unitId);
      setStatus("Token de unidad guardada actualizado");
    }

    setEditingToken(null);
  }

  function requestGridSizeChange() {
    const width = Number.parseInt(gridWidthDraft, 10);
    const height = Number.parseInt(gridHeightDraft, 10);

    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < MIN_GRID_SIZE ||
      height < MIN_GRID_SIZE ||
      width > MAX_GRID_SIZE ||
      height > MAX_GRID_SIZE
    ) {
      setStatus(`El tablero debe medir entre ${MIN_GRID_SIZE} y ${MAX_GRID_SIZE} celdas por lado`);
      return;
    }

    if (width === grid.width && height === grid.height) {
      setStatus("El tablero ya tiene ese tamaño");
      return;
    }

    setPendingGridSize({ width, height });
  }

  function applyGridSize() {
    if (!pendingGridSize) return;

    const nextGrid = resizeGrid(grid, pendingGridSize.width, pendingGridSize.height);

    setGrid(nextGrid);
    setBoardUnits((previous) =>
      previous.filter((unit) => canPlaceUnit(unit, nextGrid, previous, unit.id)),
    );
    setSelectedUnitId(null);
    setUnitModalId(null);
    setResizeDrag(null);
    setPendingGridSize(null);
    setStatus("Tamaño del tablero actualizado");
  }

  function handleBackgroundFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      setBackgroundImage(typeof reader.result === "string" ? reader.result : null);
      setBackgroundImagePath(null);
      setBackgroundImageMode("custom");
    };
    reader.readAsDataURL(file);
  }

  function handleRulerMouseMove(event: React.MouseEvent<HTMLDivElement>) {
    if (mode !== "ruler" || !rulerStart || !isRulerDrawing) return;

    const pointer = getBoardPointerFromEvent(event, grid);
    if (!pointer) return;

    setRulerEnd((currentEnd) => (arePointsEqual(currentEnd, pointer.cell) ? currentEnd : pointer.cell));
    setRulerCursorPosition(pointer.position);
  }

  function handleBoardMouseDown(event: React.MouseEvent<HTMLDivElement>) {
    if (mode !== "height" || event.button !== 0) return;

    const pointer = getBoardPointerFromEvent(event, grid);
    if (!pointer) return;

    event.preventDefault();
    setHeightBrushPosition(pointer.position);
    setIsPaintingHeight(true);
    paintHeight(pointer.cell);
  }

  function handleBoardMouseMove(event: React.MouseEvent<HTMLDivElement>) {
    if (mode === "ruler") {
      handleRulerMouseMove(event);
      return;
    }

    if (isBattleStarted && battlePhase === "movement" && movingUnit) {
      const pointer = getBoardPointerFromEvent(event, grid);
      if (!pointer) return;

      setMovementCursorCell((currentCell) =>
        arePointsEqual(currentCell, pointer.cell) ? currentCell : pointer.cell,
      );
      return;
    }

    if (mode !== "height") return;

    const pointer = getBoardPointerFromEvent(event, grid);
    if (!pointer) return;

    setHeightBrushPosition(pointer.position);
    if (isPaintingHeight) paintHeight(pointer.cell);
  }

  function handleBoardClick(event: React.MouseEvent<HTMLDivElement>) {
    if (mode === "height") return;

    const pointer = getBoardPointerFromEvent(event, grid);
    if (!pointer) return;

    handleCellClick(pointer.cell);
  }

  function handleGridMouseLeave() {
    setDragTargetCell(null);
    setIsPaintingHeight(false);
    setHeightBrushPosition(null);
    if (isRulerDrawing) setRulerCursorPosition(null);
    if (movingUnit) setMovementCursorCell(null);
  }

  function paintHeight(cell: Point) {
    setGrid((previous) => setBrushHeight(previous, cell, currentHeight, heightBrushSize));
    setStatus(`Altura ${currentHeight} aplicada con pincel ${heightBrushSize}x${heightBrushSize}`);
  }

  function applyUserLibrary(library: UserLibraryData, markAsSaved: boolean, persistLocal = true) {
    setTokens(library.tokens);
    setSavedUnits(library.savedUnits);
    setNations(library.nations);
    if (persistLocal) {
      saveTokens(library.tokens, user.uid);
      saveSavedUnits(library.savedUnits, user.uid);
      saveNations(library.nations, user.uid);
    }
    if (markAsSaved) lastSavedUserLibraryRef.current = JSON.stringify(library);
  }



  async function closeSession() {
    if (!auth) {
      setStatus("Firebase no esta configurado todavia");
      return;
    }

    try {
      await signOut(auth);
    } catch {
      setStatus("No se pudo cerrar sesion");
    }
  }

  function changeLanguage(nextLanguage: Language) {
    setLanguage(nextLanguage);
    setStatus(nextLanguage === "es" ? "Idioma cambiado a español" : "Language changed to English");
  }

  const rulerDistance = rulerStart && rulerEnd ? distanceInMeters(rulerStart, rulerEnd) : null;
  const rulerLine =
    rulerStart && rulerEnd
      ? {
          start: getCellCenter(rulerStart, grid),
          end: getCellCenter(rulerEnd, grid),
        }
      : null;
  const rulerBadgePosition =
    rulerCursorPosition ?? (rulerEnd ? getCellCenter(rulerEnd, grid) : null);

  if (appScreen === "skins") {
    return (
      <SkinCreator
        l={l}
        userId={user.uid}
        savedSkins={savedSkins}
        onSavedSkinsChange={setSavedSkins}
        accessories={skinAccessories}
        onAccessoriesChange={setSkinAccessories}
        onBack={() => setAppScreen("home")}
      />
    );
  }

  return (
    <main className={appScreen === "home" ? "homeShell" : "appShell"}>
      {appScreen === "home" ? (
        <>
          <section className="homeMenuPanel">
            <div className="homeBrand">
              <h1>Nova Areas</h1>
              <p>{l("Menu de inicio")}</p>
            </div>
            <div className="homeActions">
              <button className="primary" onClick={startNewBattleFromHome}>
                {l("Iniciar batalla")}
              </button>
              <button disabled={isLoadingBattles} onClick={() => void openBattleList()}>
                {l("Cargar batalla")}
              </button>
              <button className="primary" onClick={() => setAppScreen("skins")}>
                {l("Creador de skins")}
              </button>
              <button className={rightPanel === "tokens" ? "selected" : ""} onClick={() => setRightPanel("tokens")}>
                {l("Lista de tokens")}
              </button>
              <button className={rightPanel === "units" ? "selected" : ""} onClick={() => setRightPanel("units")}>
                {l("Lista de unidades")}
              </button>
              <button className={rightPanel === "nations" ? "selected" : ""} onClick={() => setRightPanel("nations")}>
                {l("Lista de naciones")}
              </button>
              <button onClick={() => setIsSettingsOpen(true)}>
                {text.settings}
              </button>
              <button className="danger" onClick={() => void closeSession()}>
                {l("Cerrar sesion")}
              </button>
            </div>
          </section>

          <section className="homeLibraryPanel">
            <div className="libraryHeader">
              <h2>
                {rightPanel === "tokens"
                  ? l("Lista de tokens")
                  : rightPanel === "units"
                    ? l("Lista de unidades")
                    : l("Lista de naciones")}
              </h2>
            </div>

            {rightPanel === "tokens" && (
              <section className="libraryPanel">
                <div className="listStack">
                  <button className="libraryAction primary" onClick={() => setIsTokenCreatorOpen(true)}>
                    {l("Crear token")}
                  </button>
                  {tokens.length === 0 && <p className="emptyText">{l("No hay tokens creados.")}</p>}
                  {tokens.map((token) => (
                    <div
                      className={`listItem tokenCard ${selectedTokenId === token.id ? "selected" : ""}`}
                      key={token.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedTokenId(token.id);
                        setMode("tokens");
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          setSelectedTokenId(token.id);
                          setMode("tokens");
                        }
                      }}
                    >
                      <span>
                        <strong>{token.nameToken}</strong>
                        <small>{formatTokenType(token.typeToken)}</small>
                      </span>
                      <span className="statLine">
                        {l("Vida")}: {token.currentLife}/{token.baseLife} · {l("Armadura")}: {formatTokenArmor(token)}
                      </span>
                      <span className="statLine">
                        {l("Daño")}: {formatTokenDamage(token)} · {l("Alcance")}: {formatWithSkin(token.aim, token.skinModifiers?.aim)} ·{" "}
                    {l("Velocidad")}: {formatWithSkin(token.speed ?? 0, token.skinModifiers?.speed)}
                      </span>
                      <span className="statLine">
                        {l("Puntería")}: {token.accuracy ?? 100}%
                      </span>
                      <span className="statLine">{formatTokenNationEra(token, nations, l)}</span>
                      <button
                        className="libraryAction compact"
                        onClick={(event) => {
                          event.stopPropagation();
                          openTokenEditor({ token, scope: "template" });
                        }}
                      >
                        {l("Editar plantilla")}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {rightPanel === "units" && (
              <section className="libraryPanel">
                <div className="listStack">
                  {savedUnits.length === 0 && (
                    <p className="emptyText">{l("Guarda una unidad desde el modal de una unidad colocada.")}</p>
                  )}
                  {savedUnits.map((unit) => (
                    <div
                      className={`listItem unitLibraryCard ${selectedSavedUnitId === unit.id ? "selected" : ""}`}
                      key={unit.id}
                    >
                      <button
                        className="libraryDragArea"
                        onClick={() => {
                          setSelectedSavedUnitId(unit.id);
                          setMode("units");
                        }}
                      >
                        <span>
                          <strong>{l("Unidad")}</strong>
                          <small>
                            {unit.sizeX}x{unit.sizeY} · {unit.tokens.length} tokens
                          </small>
                        </span>
                      </button>
                      <button
                        className="libraryAction compact infoButton"
                        onClick={() => {
                          setSelectedSavedUnitId(unit.id);
                          setSavedUnitModalId(unit.id);
                          setUnitFilter("TODOS");
                        }}
                      >
                        {l("Info")}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {rightPanel === "nations" && (
              <section className="libraryPanel">
                <div className="listStack nationList">
                  <button className="libraryAction primary" onClick={openNationCreator}>
                    {l("Crear nación")}
                  </button>
                  {nations.length === 0 && <p className="emptyText">{l("No hay naciones creadas.")}</p>}
                  {nations.map((nation) => (
                    <div className="nationRow" key={nation.id}>
                      <div className="nationInfo">
                        <div className="nationIdentity">
                          {getNationDisplayFlag(nation) ? (
                            <img className="nationIcon" src={getNationDisplayFlag(nation) ?? ""} alt="" />
                          ) : (
                            <span className="nationIcon placeholder">{getNationInitials(nation.name)}</span>
                          )}
                          <strong>{nation.name}</strong>
                        </div>
                        <div className="nationEraList">
                          {nation.eras.map((era) => (
                            <span className="nationEraPill" key={era.id}>
                              {era.flag ? <img src={era.flag} alt="" /> : <span>{getNationInitials(nation.name)}</span>}
                              {era.year}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="nationActions">
                        <button className="libraryAction compact" onClick={() => openNationEditor(nation)}>
                          {l("Editar")}
                        </button>
                        <button className="libraryAction compact danger" onClick={() => deleteNation(nation.id)}>
                          {l("Eliminar")}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </section>
        </>
      ) : (
        <>
      <aside className="sidePanel">
        <header className="brandBlock">
          <div>
            <h1>Nova Areas</h1>
            <p>{l("Prototipo web del tablero táctico")}</p>
          </div>
          <span className="statusPill">{translateStatus(status, language)}</span>
        </header>

        {isBattleStarted ? (
          <>
            <section className="panelSection battleTeamPanel">
              <h2>{l("Turno")}</h2>
              <div className={`teamStatus ${battleTurnTeam}`}>
                <strong>{formatTeam(battleTurnTeam)}</strong>
                <span>{battleTeamNation?.name ?? l("Sin nación")}</span>
                {battleTeamEra && <span>{battleTeamEra.year}</span>}
                <small>{l("Fase:")} {battlePhase === "movement" ? l("movimiento") : l("ataque")}</small>
              </div>
              <div className="summaryGrid">
                <span>
                  <strong>{battleTeamUnits.length}</strong>
                  {l("Unidades")}
                </span>
                <span>
                  <strong>{battleTeamTokenCount}</strong>
                  {l("Tokens")}
                </span>
              </div>
              <button
                className="primary"
                disabled={isMovementAnimating}
                onClick={battlePhase === "movement" ? finalizeMovementRoutes : handleAttackPhaseAction}
              >
                {battlePhase === "movement" ? l("Finalizar movimiento") : l("Finalizar ataque")}
              </button>
              <button className="danger" disabled={isMovementAnimating} onClick={surrenderActiveTeam}>
                {l("Rendirse")}
              </button>
            </section>

            <section className="panelSection compactControls">
              <h2>{l("Tablero")}</h2>
              <label>
                {l("Capa")}
                <div className="stepper">
                  <button onClick={() => setCurrentLayer((currentLayer + MAX_LAYERS - 1) % MAX_LAYERS)}>-</button>
                  <strong>{currentLayer + 1}</strong>
                  <button onClick={() => setCurrentLayer((currentLayer + 1) % MAX_LAYERS)}>+</button>
                </div>
              </label>
            </section>
          </>
        ) : (
          <>
            <section className="panelSection">
              <h2>{l("Herramientas")}</h2>
              <label>
                {l("Herramienta")}
                <select
                  value={mode === "height" || mode === "ruler" ? mode : "select"}
                  onChange={(event) => changeMode(event.target.value as Mode)}
                >
                  <option value="select">{l("Seleccionar")}</option>
                  <option value="height">{l("Alturas")}</option>
                  <option value="ruler">{l("Regla")}</option>
                </select>
              </label>
            </section>

            <section className="panelSection teamSection">
              <h2>{l("Equipo")}</h2>
              <label>
                {l("Equipo")}
                <select value={currentTeam} onChange={(event) => setCurrentTeam(event.target.value as Team)}>
                  {teams.map((team) => (
                    <option key={team} value={team}>
                      {formatTeam(team)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {l("Nación")}
                <select
                  value={teamNations[currentTeam].nationId}
                  onChange={(event) => updateTeamNation(currentTeam, event.target.value)}
                >
                  <option value="">{l("Sin nación")}</option>
                  {nations.map((nation) => (
                    <option key={nation.id} value={nation.id}>
                      {nation.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {l("Época")}
                <select
                  disabled={!teamNations[currentTeam].nationId}
                  value={teamNations[currentTeam].eraId}
                  onChange={(event) => updateTeamNationEra(currentTeam, event.target.value)}
                >
                  <option value="">{l("Sin época")}</option>
                  {nations
                    .find((nation) => nation.id === teamNations[currentTeam].nationId)
                    ?.eras.map((era) => (
                      <option key={era.id} value={era.id}>
                        {era.year}
                      </option>
                    ))}
                </select>
              </label>
            </section>

            <section className="panelSection compactControls">
              <h2>{l("Tablero")}</h2>
              <label>
                {l("Capa")}
                <div className="stepper">
                  <button onClick={() => setCurrentLayer((currentLayer + MAX_LAYERS - 1) % MAX_LAYERS)}>-</button>
                  <strong>{currentLayer + 1}</strong>
                  <button onClick={() => setCurrentLayer((currentLayer + 1) % MAX_LAYERS)}>+</button>
                </div>
              </label>
              <div className="twoColumns">
                <label>
                  {l("Ancho")}
                  <input value={gridWidthDraft} onChange={(event) => setGridWidthDraft(event.target.value)} />
                </label>
                <label>
                  {l("Alto")}
                  <input value={gridHeightDraft} onChange={(event) => setGridHeightDraft(event.target.value)} />
                </label>
              </div>
              <button onClick={requestGridSizeChange}>{l("Aplicar tamaño")}</button>
              <label className="fileControl">
                {l("Fondo")}
                <input accept="image/png,image/jpeg" type="file" onChange={handleBackgroundFile} />
              </label>
              <button
                onClick={() => {
                  setBackgroundImage(null);
                  setBackgroundImagePath(null);
                  setBackgroundImageMode("none");
                }}
              >
                {l("Quitar fondo")}
              </button>
            </section>
          </>
        )}

      </aside>

      <section className="boardArea">
        <div className="topBar">
          <div className="battleTitleControl">
            <input
              aria-label={l("Nombre de la batalla")}
              value={battleTitle}
              onChange={(event) => setBattleTitle(event.target.value)}
            />
            <strong>{modeLabel(mode)}</strong>
            <span>
              {mode === "tokens" && selectedToken
                ? ` · ${l("arrastra")} ${selectedToken.nameToken}`
                : mode === "units" && selectedSavedUnit
                  ? ` · ${l("arrastra una unidad guardada")}`
                  : dragPayload?.kind === "boardUnit"
                    ? ` · ${l("arrastra para mover")}`
                    : ""}
            </span>
          </div>
          <div className="topBarCenter">
            {isBattleStarted ? (
              <strong className="battleBadge">{l("Batalla en curso")}</strong>
            ) : (
              <button className="primary" onClick={() => setIsBattleStartModalOpen(true)}>
                {l("Comenzar batalla")}
              </button>
            )}
          </div>
          <div className="topBarActions">
            {(isBattleStarted || battleLog.length > 0) && (
              <button className="battleLogTab" onClick={() => setIsBattleLogOpen(true)}>
                {l("Log de batalla")} ({battleLog.length})
              </button>
            )}
            <button className="primary" disabled={isSavingBattle} onClick={() => void saveCurrentBattle()}>
              {isSavingBattle ? l("Guardando...") : l("Guardar batalla")}
            </button>
            {isBattleStarted && (
              <button
                className="primary"
                disabled={isMovementAnimating}
                onClick={battlePhase === "movement" ? finalizeMovementRoutes : handleAttackPhaseAction}
              >
                {battlePhase === "movement" ? l("Finalizar movimiento") : l("Finalizar ataque")}
              </button>
            )}
            {isBattleStarted && (
              <button className="danger" disabled={isMovementAnimating} onClick={surrenderActiveTeam}>
                {l("Rendirse")}
              </button>
            )}
            {mode === "height" && (
              <div className="heightToolbar">
                <label className="heightToolbarControl">
                  {l("Altura")}
                  <input
                    min={MIN_HEIGHT_VALUE}
                    max={MAX_HEIGHT_VALUE}
                    type="number"
                    value={currentHeight}
                    onChange={(event) =>
                      setCurrentHeight(
                        clampInteger(Number.parseInt(event.target.value || "0", 10), MIN_HEIGHT_VALUE, MAX_HEIGHT_VALUE, 0),
                      )
                    }
                  />
                </label>
                <label className="heightToolbarControl brushControl">
                  {l("Pincel")}
                  <input
                    min="1"
                    max={MAX_BRUSH_SIZE}
                    type="range"
                    value={heightBrushSize}
                    onChange={(event) =>
                      setHeightBrushSize(clampInteger(Number.parseInt(event.target.value, 10), 1, MAX_BRUSH_SIZE, 1))
                    }
                  />
                  <strong>{heightBrushSize}x{heightBrushSize}</strong>
                </label>
              </div>
            )}
            {rulerDistance !== null && <strong className="distanceBadge">{formatMeters(rulerDistance)}</strong>}
            {movementDistance !== null && <strong className="distanceBadge">{formatMeters(movementDistance)}</strong>}
            <div className="viewControls">
              <span>{Math.round(boardZoom * 100)}%</span>
              <button onClick={() => centerBoardOnGrid()}>
                {l("Centrar")}
              </button>
            </div>
          </div>
        </div>

        <div
          ref={boardFrameRef}
          className={`boardFrame ${panStart ? "panning" : ""}`}
          onContextMenu={(event) => event.preventDefault()}
          onMouseDown={startBoardPan}
          onMouseLeave={stopBoardPan}
          onMouseMove={moveBoardPan}
          onMouseUp={stopBoardPan}
          onWheel={handleBoardWheel}
        >
          <div
            className="mapLayer"
            style={{
              transform: `translate(${boardPan.x}px, ${boardPan.y}px) scale(${boardZoom})`,
            }}
          >
          <div
            ref={gridBoardRef}
            className={`gridBoard ${mode === "height" ? "heightMode" : ""} ${
              shouldShowHeightOverlay ? "heightOverlayMode" : ""
            }`}
            onClick={handleBoardClick}
            onDragLeave={() => setDragTargetCell(null)}
            onDragOver={handleBoardDragOver}
            onDrop={handleBoardDrop}
            onMouseDown={handleBoardMouseDown}
            onMouseLeave={handleGridMouseLeave}
            onMouseMove={handleBoardMouseMove}
            style={{
              gridTemplateColumns: `repeat(${grid.width}, ${CELL_SIZE}px)`,
              gridTemplateRows: `repeat(${grid.height}, ${CELL_SIZE}px)`,
              width: grid.width * CELL_SIZE,
              height: grid.height * CELL_SIZE,
            }}
          >
            {backgroundImage && <img className="boardBackground" src={backgroundImage} alt="" />}
            {rulerLine && (
              <svg
                aria-hidden="true"
                className="rulerOverlay"
                viewBox={`0 0 ${grid.width * CELL_SIZE} ${grid.height * CELL_SIZE}`}
              >
                <line
                  className="rulerLine"
                  x1={rulerLine.start.x}
                  y1={rulerLine.start.y}
                  x2={rulerLine.end.x}
                  y2={rulerLine.end.y}
                />
                <circle className="rulerEndpoint" cx={rulerLine.start.x} cy={rulerLine.start.y} r="5" />
                <circle className="rulerEndpoint" cx={rulerLine.end.x} cy={rulerLine.end.y} r="5" />
              </svg>
            )}
            {rulerDistance !== null && rulerBadgePosition && (
              <strong
                className="rulerCursorBadge"
                style={{
                  left: rulerBadgePosition.x,
                  top: rulerBadgePosition.y,
                }}
              >
                {formatMeters(rulerDistance)}
              </strong>
            )}
            {attackRanges && (
              <svg
                aria-hidden="true"
                className="attackRangeOverlay"
                viewBox={`0 0 ${grid.width * CELL_SIZE} ${grid.height * CELL_SIZE}`}
              >
                {attackRanges.reducedRangedRadius > 0 && (
                  <g>
                    <circle
                      className="attackRangeCircle depletedRanged"
                      cx={attackRanges.center.x}
                      cy={attackRanges.center.y}
                      r={attackRanges.reducedRangedRadius}
                    />
                    <text
                      className="attackRangeLabel"
                      x={attackRanges.center.x}
                      y={Math.max(18, attackRanges.center.y - attackRanges.reducedRangedRadius - 10)}
                      textAnchor="middle"
                    >
                      {attackRanges.reducedRangedLabel}
                    </text>
                  </g>
                )}
                {attackRanges.rangedRadius > 0 && (
                  <circle
                    className="attackRangeCircle ranged"
                    cx={attackRanges.center.x}
                    cy={attackRanges.center.y}
                    r={attackRanges.rangedRadius}
                  />
                )}
                {attackRanges.meleeRadius > 0 && (
                  <circle
                    className="attackRangeCircle melee"
                    cx={attackRanges.center.x}
                    cy={attackRanges.center.y}
                    r={attackRanges.meleeRadius}
                  />
                )}
              </svg>
            )}
            {pendingAttackIndicators.length > 0 && (
              <svg
                aria-hidden="true"
                className="attackTargetOverlay"
                viewBox={`0 0 ${grid.width * CELL_SIZE} ${grid.height * CELL_SIZE}`}
              >
                {pendingAttackIndicators.map((indicator, index) => (
                  <g key={`attack-indicator-${index}`}>
                    {indicator.sourceCenter && (
                      <line
                        className="attackTargetLine"
                        x1={indicator.sourceCenter.x}
                        y1={indicator.sourceCenter.y}
                        x2={indicator.targetCenter.x}
                        y2={indicator.targetCenter.y}
                      />
                    )}
                    <g
                      className="attackReticle"
                      transform={`translate(${indicator.targetCenter.x} ${indicator.targetCenter.y})`}
                    >
                      <circle r={indicator.targetRadius} />
                      <line
                        x1={-indicator.targetRadius * 0.72}
                        x2={indicator.targetRadius * 0.72}
                        y1="0"
                        y2="0"
                      />
                      <line
                        x1="0"
                        x2="0"
                        y1={-indicator.targetRadius * 0.72}
                        y2={indicator.targetRadius * 0.72}
                      />
                    </g>
                  </g>
                ))}
              </svg>
            )}
            {attackParticleEffects.length > 0 && (
              <div className="attackParticleOverlay" aria-hidden="true">
                {attackParticleEffects.map((effect) => (
                  <div
                    className={`attackParticleBurst ${effect.kind}`}
                    key={effect.id}
                    style={
                      {
                        left: effect.target.x,
                        top: effect.target.y,
                        "--attack-angle": `${effect.angle}deg`,
                        "--attack-radius": `${effect.radius}px`,
                      } as CSSProperties
                    }
                  >
                    {effect.kind === "slash" &&
                      [0, 1, 2].map((slashIndex) => (
                        <span
                          className="attackSlash"
                          key={`slash-${slashIndex}`}
                          style={
                            {
                              left: -effect.radius * 0.62,
                              top: (slashIndex - 1) * 8,
                              width: effect.radius * 1.24,
                              "--slash-delay": `${slashIndex * 54}ms`,
                            } as CSSProperties
                          }
                        />
                      ))}
                    {effect.particles.map((particle) => (
                      <span
                        className={`attackParticle ${effect.kind}`}
                        key={particle.id}
                        style={
                          {
                            left: particle.x,
                            top: particle.y,
                            width: particle.size,
                            height: particle.size,
                            "--particle-dx": `${particle.dx}px`,
                            "--particle-dy": `${particle.dy}px`,
                            "--particle-delay": `${particle.delay}ms`,
                            "--particle-duration": `${particle.duration}ms`,
                            "--particle-rotation": `${particle.rotation}deg`,
                          } as CSSProperties
                        }
                      />
                    ))}
                  </div>
                ))}
              </div>
            )}
            {pendingMovementRouteViews.length > 0 && (
              <svg
                aria-hidden="true"
                className="movementOverlay"
                viewBox={`0 0 ${grid.width * CELL_SIZE} ${grid.height * CELL_SIZE}`}
              >
                {pendingMovementRouteViews.flatMap((route, routeIndex) =>
                  route.segments.map((segment, segmentIndex) => {
                    const start = getCellCenter(segment.start, grid);
                    const end = getCellCenter(segment.end, grid);

                    return (
                      <line
                        className={`movementLine pending ${segment.isValid ? "valid" : "invalid"}`}
                        key={`pending-${routeIndex}-${segmentIndex}-${segment.start.x}:${segment.start.y}-${segment.end.x}:${segment.end.y}`}
                        x1={start.x}
                        y1={start.y}
                        x2={end.x}
                        y2={end.y}
                      />
                    );
                  }),
                )}
                {pendingMovementRouteViews.flatMap((route, routeIndex) =>
                  route.points.map((point, pointIndex) => {
                    const center = getCellCenter(point, grid);

                    return (
                      <circle
                        className="movementPoint pending"
                        cx={center.x}
                        cy={center.y}
                        key={`pending-point-${routeIndex}-${pointIndex}-${point.x}:${point.y}`}
                        r={pointIndex === 0 ? 6 : 5}
                      />
                    );
                  }),
                )}
              </svg>
            )}
            {movementRoute && movementRoute.segments.length > 0 && (
              <svg
                aria-hidden="true"
                className="movementOverlay"
                viewBox={`0 0 ${grid.width * CELL_SIZE} ${grid.height * CELL_SIZE}`}
              >
                {movementRoute.segments.map((segment, index) => {
                  const start = getCellCenter(segment.start, grid);
                  const end = getCellCenter(segment.end, grid);

                  return (
                    <line
                      className={`movementLine ${segment.isValid ? "valid" : "invalid"} ${
                        segment.isPreview ? "preview" : ""
                      }`}
                      key={`${segment.start.x}:${segment.start.y}-${segment.end.x}:${segment.end.y}-${index}`}
                      x1={start.x}
                      y1={start.y}
                      x2={end.x}
                      y2={end.y}
                    />
                  );
                })}
                {movementRoute.points.map((point, index) => {
                  const center = getCellCenter(point, grid);

                  return (
                    <circle
                      className="movementPoint"
                      cx={center.x}
                      cy={center.y}
                      key={`${point.x}:${point.y}-${index}`}
                      r={index === 0 ? 6 : 5}
                    />
                  );
                })}
              </svg>
            )}
            {mode === "height" && heightBrushPosition && (
              <div
                aria-hidden="true"
                className="heightBrushCursor"
                style={{
                  left: heightBrushPosition.x,
                  top: heightBrushPosition.y,
                  width: heightBrushSize * CELL_SIZE,
                  height: heightBrushSize * CELL_SIZE,
                }}
              />
            )}
            {visibleCells.map((cell) => {
              const cellKey = getCellKey(cell);
              const isCurrentlyVisible = !isBattleStarted || currentVisibleCellKeys.has(cellKey);
              const isExplored = !isBattleStarted || exploredCellKeys.has(cellKey);
              const isFogEdge =
                isBattleStarted && isCurrentlyVisible && isCellOnFogEdge(cell, currentVisibleCellKeys, grid);
              const isBlocked = grid.cells[cell.x][cell.y].height >= MAX_BLOCK_HEIGHT;
              const isRulerPoint =
                (rulerStart?.x === cell.x && rulerStart.y === cell.y) || (rulerEnd?.x === cell.x && rulerEnd.y === cell.y);
              const isDragTarget = dragTargetCell?.x === cell.x && dragTargetCell.y === cell.y;

              return (
                <div
                  className={`gridCell ${isBlocked ? "blocked" : ""} ${isRulerPoint ? "rulerPoint" : ""} ${
                    isDragTarget ? "dragTarget" : ""
                  } ${isBattleStarted && !isExplored ? "fogHidden" : ""} ${
                    isBattleStarted && isExplored && !isCurrentlyVisible ? "fogMemory" : ""
                  } ${isFogEdge ? "fogEdge" : ""}`}
                  key={`${cell.x}-${cell.y}`}
                  style={{
                    "--height-color": getHeightColor(
                      grid.cells[cell.x][cell.y].height,
                      isDraggingPlacement ? 0.26 : 0.72,
                    ),
                    gridColumn: cell.x + 1,
                    gridRow: grid.height - cell.y,
                  } as CSSProperties}
                >
                  {shouldShowHeightOverlay && <span>{grid.cells[cell.x][cell.y].height}</span>}
                </div>
              );
            })}

            {dragPreview?.type === "unit" && (
              <div
                className={`unitDropPreview ${dragPreview.unit.team} ${dragPreview.canPlace ? "allowed" : "blocked"}`}
                style={{
                  gridColumn: `${dragPreview.unit.originCellX + 1} / span ${dragPreview.unit.sizeX}`,
                  gridRow: `${grid.height - dragPreview.unit.originCellY - dragPreview.unit.sizeY + 1} / span ${
                    dragPreview.unit.sizeY
                  }`,
                }}
              />
            )}

            {visibleBoardUnits
              .map((unit) => {
                const isInactiveTurnUnit = isBattleStarted && unit.team !== battleTurnTeam;
                const attackCandidates = attackingUnit?.team === battleTurnTeam ? [attackingUnit] : availableAttackUnits;
                const isAttackableTarget =
                  isAttackTargetingActive &&
                  isInactiveTurnUnit &&
                  getAttackContributions(attackCandidates, unit).length > 0;

                return (
                <div
                  className={`unitOnBoard ${unit.team} ${selectedUnitId === unit.id ? "selectedUnit" : ""} ${
                    dragPayload?.kind === "boardUnit" && dragPayload.unitId === unit.id ? "draggingOriginal" : ""
                  } ${movedUnitIds.includes(unit.id) ? "movedUnit" : ""} ${
                    attackedUnitIds.includes(unit.id) ||
                    pendingAttackTargets.some((pendingAttack) => pendingAttack.attackerId === unit.id)
                      ? "attackedUnit"
                      : ""
                  } ${isAttackableTarget ? "attackTargetUnit" : ""} ${
                    pendingAttackTargetIds.has(unit.id) ? "selectedAttackTargetUnit" : ""
                  } ${
                    isInactiveTurnUnit && !isAttackableTarget ? "inactiveTurnUnit" : ""
                  } ${
                    resizeDrag?.unitId === unit.id ? "resizingUnit" : ""
                  } ${
                    dragPreview?.type === "targetUnit" && dragPreview.unit.id === unit.id
                      ? dragPreview.canPlace
                        ? "dropTargetUnit"
                        : "blockedDropTargetUnit"
                      : ""
                  }`}
                  draggable={!isBattleStarted && mode !== "height"}
                  key={unit.id}
                  role="button"
                  tabIndex={isInactiveTurnUnit && !isAttackableTarget ? -1 : 0}
                  onClick={(event) => {
                    if (suppressUnitClickAfterResizeRef.current) {
                      event.stopPropagation();
                      return;
                    }

                    if (mode === "ruler" || mode === "height") return;

                    event.stopPropagation();
                    handleUnitClick(unit);
                  }}
                  onKeyDown={(event) => {
                    if (isInactiveTurnUnit && !isAttackableTarget) return;
                    if (mode === "ruler" || mode === "height") return;
                    if (event.key === "Enter" || event.key === " ") handleUnitClick(unit);
                  }}
                  onDragEnd={finishDrag}
                  onDragOver={(event) => {
                    if (dragPayload?.kind === "token") event.preventDefault();
                  }}
                  onDragStart={(event) => {
                    if (isBattleStarted) {
                      event.preventDefault();
                      return;
                    }

                    event.stopPropagation();
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", unit.id);
                    setTransparentDragImage(event);
                    startDrag({ kind: "boardUnit", unitId: unit.id });
                  }}
                  onDrop={(event) => handleUnitDrop(event, unit)}
                  style={{
                    gridColumn: `${unit.originCellX + 1} / span ${unit.sizeX}`,
                    gridRow: `${grid.height - unit.originCellY - unit.sizeY + 1} / span ${unit.sizeY}`,
                    transform: movementAnimationOffsets[unit.id]
                      ? `translate(${movementAnimationOffsets[unit.id].x}px, ${movementAnimationOffsets[unit.id].y}px)`
                      : undefined,
                  }}
                >
                  {!isBattleStarted && (
                    <button
                      className="resizeHandle"
                      title={l("Cambiar tamaño")}
                      onClick={(event) => {
                        event.stopPropagation();
                      }}
                      onDragStart={(event) => event.preventDefault()}
                      onMouseDown={(event) => startUnitResize(event, unit)}
                    />
                  )}
                  <div className="unitHeader">
                    <strong>{unit.tokens.length}</strong>
                    <span>{formatTeam(unit.team)}</span>
                    {isBattleStarted && <span>{unit.morale ?? 100}%</span>}
                    {isBattleStarted && <span>E {formatCompactNumber(unit.currentStamina ?? unit.maxStamina ?? DEFAULT_UNIT_STAMINA)}</span>}
                    {isBattleStarted && unit.maxAmmo > 0 && <span>M {formatCompactNumber(unit.currentAmmo)}</span>}
                    <span>{unit.sizeX}x{unit.sizeY}</span>
                  </div>
                  <div className="unitTokensVisual" style={getTokenVisualStyle(unit.tokens.length)}>
                    {unit.tokens.slice(0, maxTokensForUnit(unit)).map((token, index) => (
                      <span
                        className={`unitTokenChip ${token.typeToken.toLowerCase()}`}
                        key={`${token.id}-${index}`}
                        title={`${token.nameToken} · ${formatTokenType(token.typeToken)}`}
                  >
                    {getTokenInitials(token)}
                  </span>
                ))}
              </div>
            </div>
                );
              })}
          </div>
          </div>
        </div>
      </section>

      <aside className="unitPanel">
        {isBattleStarted ? (
          <div className="battleSelectionPanel">
            <div className="libraryHeader">
              <h2>{l("Unidad seleccionada")}</h2>
            </div>

            {!selectedUnit ? (
              <p className="emptyText">{l("Selecciona una unidad del tablero para ver sus datos.")}</p>
            ) : (
              <>
                <div className={`unitTitle selectedUnitTitle ${selectedUnit.team}`}>
                  <strong>
                    {formatTeam(selectedUnit.team)} · {l("Capa")} {selectedUnit.layer + 1} · {selectedUnit.sizeX}x{selectedUnit.sizeY}
                  </strong>
                  <small>
                    {selectedUnit.tokens.length}/{maxTokensForUnit(selectedUnit)} tokens · {l("Moral")} {selectedUnit.morale ?? 100}% · {l("Estamina")}{" "}
                    {formatCompactNumber(selectedUnit.currentStamina ?? selectedUnit.maxStamina ?? DEFAULT_UNIT_STAMINA)}/
                    {formatCompactNumber(selectedUnit.maxStamina ?? DEFAULT_UNIT_STAMINA)}
                    {selectedUnit.maxAmmo > 0
                      ? ` · ${l("Municion")} ${formatCompactNumber(selectedUnit.currentAmmo)}/${formatCompactNumber(selectedUnit.maxAmmo)}`
                      : ""}
                  </small>
                </div>

                <div className="buttonRow">
                  <button onClick={() => openMoraleEditor(selectedUnit)}>{l("Editar moral")}</button>
                  {selectedUnit.maxAmmo > 0 && (
                    <button onClick={() => setUnitAmmoToOneForTest(selectedUnit.id)}>{l("Test municion 1")}</button>
                  )}
                  {battlePhase === "movement" && (
                    <button
                      className="primary"
                      disabled={
                        selectedUnit.team !== battleTurnTeam ||
                        movedUnitIds.includes(selectedUnit.id) ||
                        movingUnitId === selectedUnit.id ||
                        isMovementAnimating
                      }
                      onClick={startSelectedUnitMovement}
                    >
                      {l("Iniciar movimiento")}
                    </button>
                  )}
                  {movingUnitId === selectedUnit.id && <button onClick={clearMovementRoute}>{l("Cancelar")}</button>}
                </div>
                {movingUnitId === selectedUnit.id && (
                  <p className="emptyText">{l("Click izquierdo para puntos. Click derecho para confirmar.")}</p>
                )}
                {battlePhase === "attack" && (
                  <p className="emptyText">
                    {selectedAttackTargetUnit
                      ? `${language === "es" ? "Objetivo marcado" : "Marked target"}: ${formatTeam(selectedAttackTargetUnit.team)} ${selectedAttackTargetUnit.sizeX}x${selectedAttackTargetUnit.sizeY}. ${
                          language === "es"
                            ? `Esta unidad puede hacer hasta ${selectedAttackDamage} de daño.`
                            : `This unit can deal up to ${selectedAttackDamage} damage.`
                        }`
                      : l("Marca una unidad enemiga en alcance y pulsa Finalizar ataque en la barra superior.")}
                  </p>
                )}

                <div className="summaryGrid">
                  <span>
                    <strong>{selectedUnit.morale ?? 100}%</strong>
                    {l("Moral")}
                  </span>
                  <span>
                    <strong>
                      {formatCompactNumber(selectedUnit.currentStamina ?? selectedUnit.maxStamina ?? DEFAULT_UNIT_STAMINA)}/
                      {formatCompactNumber(selectedUnit.maxStamina ?? DEFAULT_UNIT_STAMINA)}
                    </strong>
                    {l("Estamina")}
                  </span>
                  <span>
                    <strong>{Math.round(getStaminaCombatMultiplier(selectedUnit) * 100)}%</strong>
                    {l("Eficiencia")}
                  </span>
                  {selectedUnit.maxAmmo > 0 && (
                    <span>
                      <strong>
                        {formatCompactNumber(selectedUnit.currentAmmo)}/{formatCompactNumber(selectedUnit.maxAmmo)}
                      </strong>
                      {l("Municion")}
                    </span>
                  )}
                  <span>
                    <strong>{selectedBoardUnitSummary.life}</strong>
                    {l("Vida")}
                  </span>
                  <span>
                    <strong>{selectedBoardUnitSummary.armor}</strong>
                    {l("Armadura")}
                  </span>
                  <span>
                    <strong>{selectedBoardUnitSummary.damage}</strong>
                    {l("Daño")}
                  </span>
                  <span>
                    <strong>{selectedBoardUnitSummary.aim}</strong>
                    {l("Alcance total")}
                  </span>
                  <span>
                    <strong>{selectedBoardUnitSummary.rangedDamage}</strong>
                    {l("Daño larga")}
                  </span>
                  <span>
                    <strong>{selectedBoardUnitSummary.meleeDamage}</strong>
                    {l("Daño cercana")}
                  </span>
                  <span>
                    <strong>{selectedBoardUnitSummary.rangedAim}</strong>
                    {l("Alcance largo")}
                  </span>
                  <span>
                    <strong>{selectedBoardUnitSummary.meleeAim}</strong>
                    {l("Alcance cercano")}
                  </span>
                </div>

                <div className="listStack tokenListInUnit">
                  {selectedUnit.tokens.map((token, index) => (
                    <div className="unitTokenRow" key={`${token.id}-${index}`}>
                      <div>
                        <strong>{token.nameToken}</strong>
                        <small>
                          {l("Vida")}: {token.currentLife}/{token.baseLife} · {l("Armadura")}: {formatTokenArmor(token)} ·{" "}
                          {formatTokenType(token.typeToken)}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <>
        <div className="libraryHeader">
          <h2>{l("Biblioteca")}</h2>
          <label>
            {l("Lista")}
            <select value={rightPanel} onChange={(event) => setRightPanel(event.target.value as RightPanel)}>
              <option value="tokens">{l("Tokens")}</option>
              <option value="units">{l("Unidades")}</option>
              <option value="nations">{l("Naciones")}</option>
            </select>
          </label>
        </div>

        {rightPanel === "tokens" && (
          <section className="libraryPanel">
            <p className="emptyText">{l("Arrastra un token al tablero o encima de una unidad.")}</p>
            <div className="listStack">
              <button className="libraryAction primary" onClick={() => setIsTokenCreatorOpen(true)}>
                {l("Crear token")}
              </button>
              {tokens.length === 0 && <p className="emptyText">{l("No hay tokens creados.")}</p>}
              {tokens.map((token) => (
                <div
                  className={`listItem tokenCard ${selectedTokenId === token.id ? "selected" : ""} ${dragPayload?.kind === "token" && dragPayload.tokenId === token.id ? "draggingSource" : ""}`}
                  key={token.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSelectedTokenId(token.id);
                    setMode("tokens");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      setSelectedTokenId(token.id);
                      setMode("tokens");
                    }
                  }}
                  onMouseDown={(event) => {
                      if (event.button !== 0) return;
                      event.preventDefault();
                      startDrag({ kind: "token", tokenId: token.id });
                    }}
                >
                  <span>
                    <strong>{token.nameToken}</strong>
                    <small>{formatTokenType(token.typeToken)}</small>
                  </span>
                  <span className="statLine">
                    {l("Vida")}: {token.currentLife}/{token.baseLife} · {l("Armadura")}: {formatTokenArmor(token)}
                  </span>
                  <span className="statLine">
                    {l("Daño")}: {formatTokenDamage(token)} · {l("Alcance")}: {formatWithSkin(token.aim, token.skinModifiers?.aim)} ·{" "}
                    {l("Velocidad")}: {formatWithSkin(token.speed ?? 0, token.skinModifiers?.speed)}
                  </span>
                  <span className="statLine">
                    {l("Puntería")}: {token.accuracy ?? 100}%
                  </span>
                  <span className="statLine">{formatTokenNationEra(token, nations, l)}</span>
                  <button
                    className="libraryAction compact"
                    // Sin esto el mousedown llega a la tarjeta, empieza el arrastre y la tarjeta deja de recibir el click.
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      openTokenEditor({ token, scope: "template" });
                    }}
                  >
                    {l("Editar plantilla")}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {rightPanel === "units" && (
          <section className="libraryPanel">
            <p className="emptyText">{l("Arrastra una unidad guardada al tablero. Info solo edita la unidad guardada.")}</p>
            <div className="listStack">
              {savedUnits.length === 0 && <p className="emptyText">{l("Guarda una unidad desde el modal de una unidad colocada.")}</p>}
              {savedUnits.map((unit) => (
                <div className={`listItem unitLibraryCard ${selectedSavedUnitId === unit.id ? "selected" : ""} ${dragPayload?.kind === "savedUnit" && dragPayload.unitId === unit.id ? "draggingSource" : ""}`} key={unit.id}>
                  <button
                    className="libraryDragArea"
                    onClick={() => {
                      setSelectedSavedUnitId(unit.id);
                      setMode("units");
                    }}
                    onMouseDown={(event) => {
                      if (event.button !== 0) return;
                      event.preventDefault();
                      startDrag({ kind: "savedUnit", unitId: unit.id });
                    }}
                  >
                    <span>
                      <strong>{l("Unidad")}</strong>
                      <small>
                        {unit.sizeX}x{unit.sizeY} · {unit.tokens.length} tokens
                      </small>
                    </span>
                  </button>
                  <button
                    className="libraryAction compact infoButton"
                    onClick={() => {
                      setSelectedSavedUnitId(unit.id);
                      setSavedUnitModalId(unit.id);
                      setUnitFilter("TODOS");
                    }}
                  >
                    {l("Info")}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {rightPanel === "nations" && (
          <section className="libraryPanel">
            <div className="listStack nationList">
              <button className="libraryAction primary" onClick={openNationCreator}>
                {l("Crear nación")}
              </button>
              {nations.length === 0 && <p className="emptyText">{l("No hay naciones creadas.")}</p>}
              {nations.map((nation) => (
                <div className="nationRow" key={nation.id}>
                  <div className="nationInfo">
                    <div className="nationIdentity">
                      {getNationDisplayFlag(nation) ? (
                        <img className="nationIcon" src={getNationDisplayFlag(nation) ?? ""} alt="" />
                      ) : (
                        <span className="nationIcon placeholder">{getNationInitials(nation.name)}</span>
                      )}
                      <strong>{nation.name}</strong>
                    </div>
                    <div className="nationEraList">
                      {nation.eras.map((era) => (
                        <span className="nationEraPill" key={era.id}>
                          {era.flag ? <img src={era.flag} alt="" /> : <span>{getNationInitials(nation.name)}</span>}
                          {era.year}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="nationActions">
                    <button className="libraryAction compact" onClick={() => openNationEditor(nation)}>{l("Editar")}</button>
                    <button className="libraryAction compact danger" onClick={() => deleteNation(nation.id)}>
                      {l("Eliminar")}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
          </>
        )}
      </aside>
        </>
      )}

      {isSettingsOpen && (
        <div className="modalBackdrop" onMouseDown={() => setIsSettingsOpen(false)}>
          <div className="modalPanel settingsModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{text.settingsTitle}</h2>
              <button onClick={() => setIsSettingsOpen(false)}>{text.close}</button>
            </div>

            <section className="settingsSection">
              <div>
                <h3>{text.language}</h3>
                <p className="emptyText">{text.languageDescription}</p>
              </div>
              <div className="languageOptions" role="radiogroup" aria-label={text.language}>
                <button
                  className={language === "en" ? "selected" : ""}
                  onClick={() => changeLanguage("en")}
                  role="radio"
                  aria-checked={language === "en"}
                  type="button"
                >
                  {text.english}
                </button>
                <button
                  className={language === "es" ? "selected" : ""}
                  onClick={() => changeLanguage("es")}
                  role="radio"
                  aria-checked={language === "es"}
                  type="button"
                >
                  {text.spanish}
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {isBattleListOpen && (
        <div className="modalBackdrop" onMouseDown={() => setIsBattleListOpen(false)}>
          <div className="modalPanel battleListModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Cargar batalla")}</h2>
              <button onClick={() => setIsBattleListOpen(false)}>{l("Cerrar")}</button>
            </div>

            {isLoadingBattles ? (
              <p className="emptyText">{l("Cargando batallas...")}</p>
            ) : battleSummaries.length === 0 ? (
              <p className="emptyText">{l("No hay batallas guardadas.")}</p>
            ) : (
              <div className="battleList">
                {battleSummaries.map((battle) => (
                  <button
                    className="battleListItem"
                    disabled={isLoadingBattles}
                    key={battle.id}
                    onClick={() => void loadSavedBattle(battle.id)}
                  >
                    <strong>{battle.title}</strong>
                    <span>{battle.updatedAt || l("Sin fecha")}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="nationEraEditor" hidden>
              <div className="modalHeader">
                <h3>{l("Épocas")}</h3>
                <button type="button" onClick={addNationEra}>
                  {l("Añadir época")}
                </button>
              </div>
              {nationForm.eras.map((era) => (
                <div className="nationEraEditorRow" key={era.id}>
                  {era.flag ? (
                    <img className="nationIcon" src={era.flag} alt="" />
                  ) : (
                    <span className="nationIcon placeholder">{getNationInitials(nationForm.name || "N")}</span>
                  )}
                  <label>
                    {l("Año")}
                    <input value={era.year} onChange={(event) => updateNationEraYear(era.id, event.target.value)} />
                  </label>
                  <label className="fileControl compactFileControl">
                    {l("Bandera")}
                    <input
                      accept="image/png,image/jpeg,image/webp"
                      type="file"
                      onChange={(event) => updateNationEraFlag(era.id, event.target.files?.[0])}
                    />
                  </label>
                  {era.flag && (
                    <button
                      type="button"
                      onClick={() =>
                        setNationForm((previous) => ({
                          ...previous,
                          eras: previous.eras.map((currentEra) =>
                            currentEra.id === era.id ? { ...currentEra, flag: null, flagPath: null } : currentEra,
                          ),
                        }))
                      }
                    >
                      {l("Quitar")}
                    </button>
                  )}
                  <button className="danger" disabled={nationForm.eras.length <= 1} type="button" onClick={() => removeNationEra(era.id)}>
                    {l("Eliminar")}
                  </button>
                </div>
              ))}
            </div>

            <div className="nationEraEditor" hidden>
              <div className="modalHeader">
                <h3>{l("Épocas")}</h3>
                <button type="button" onClick={addNationEra}>
                  {l("Añadir época")}
                </button>
              </div>
              {nationForm.eras.map((era) => (
                <div className="nationEraEditorRow" key={era.id}>
                  {era.flag ? (
                    <img className="nationIcon" src={era.flag} alt="" />
                  ) : (
                    <span className="nationIcon placeholder">{getNationInitials(nationForm.name || "N")}</span>
                  )}
                  <label>
                    {l("Año")}
                    <input value={era.year} onChange={(event) => updateNationEraYear(era.id, event.target.value)} />
                  </label>
                  <label className="fileControl compactFileControl">
                    {l("Bandera")}
                    <input
                      accept="image/png,image/jpeg,image/webp"
                      type="file"
                      onChange={(event) => updateNationEraFlag(era.id, event.target.files?.[0])}
                    />
                  </label>
                  {era.flag && (
                    <button
                      type="button"
                      onClick={() =>
                        setNationForm((previous) => ({
                          ...previous,
                          eras: previous.eras.map((currentEra) =>
                            currentEra.id === era.id ? { ...currentEra, flag: null, flagPath: null } : currentEra,
                          ),
                        }))
                      }
                    >
                      {l("Quitar")}
                    </button>
                  )}
                  <button className="danger" disabled={nationForm.eras.length <= 1} type="button" onClick={() => removeNationEra(era.id)}>
                    {l("Eliminar")}
                  </button>
                </div>
              ))}
            </div>

            <div className="buttonRow">
              <button disabled={isLoadingBattles} onClick={() => void openBattleList()}>
                {l("Actualizar")}
              </button>
            </div>
          </div>
        </div>
      )}

      {isBattleLogOpen && (
        <div className="modalBackdrop" onMouseDown={() => setIsBattleLogOpen(false)}>
          <div className="modalPanel battleLogModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Log de batalla")}</h2>
              <div className="battleLogActions">
                <button onClick={exportBattleLogToPdf}>{l("Exportar a PDF")}</button>
                <button onClick={() => setIsBattleLogOpen(false)}>{l("Cerrar")}</button>
              </div>
            </div>

            {battleLog.length === 0 ? (
              <p className="emptyText">{l("No hay entradas en el log.")}</p>
            ) : (
              <div className="battleLogList">
                {battleLog.map((entry) => (
                  <div key={entry.id} className={`battleLogEntry battleLogEntry--${entry.team}`}>
                    <div className="battleLogEntryHeader" onClick={() => setExpandedLogEntryId(expandedLogEntryId === entry.id ? null : entry.id)}>
                      <span className={`battleLogTeamBadge battleLogTeamBadge--${entry.team}`}>
                        {formatTeam(entry.team)}
                      </span>
                      <span className="battleLogTurn">{l("Turno")} {entry.turn}</span>
                      <span className="battleLogAction">{formatLogAction(entry.action, l)}</span>
                      <span className="battleLogDesc">{translateStatus(entry.description, language)}</span>
                      <span className="battleLogTime">{new Date(entry.timestamp).toLocaleTimeString()}</span>
                      {entry.snapshot && (
                        <button className="battleLogExpandBtn" onClick={(e) => { e.stopPropagation(); setExpandedLogEntryId(expandedLogEntryId === entry.id ? null : entry.id); }}>
                          {expandedLogEntryId === entry.id ? l("Ocultar escenario") : l("Ver escenario")}
                        </button>
                      )}
                    </div>
                    {expandedLogEntryId === entry.id && entry.snapshot && (
                      <div className="battleLogSnapshot">
                        <BattleSnapshotView snapshot={entry.snapshot} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}



      {isBattleStartModalOpen && (
        <div className="modalBackdrop" onMouseDown={() => setIsBattleStartModalOpen(false)}>
          <div className="modalPanel" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Comenzar batalla")}</h2>
              <button onClick={() => setIsBattleStartModalOpen(false)}>{l("Cerrar")}</button>
            </div>
            <p className="warningText">
              {l("Si inicias la batalla, no podrás volver a modificar el tamaño del grid ni el fondo. Tampoco podrás cambiar el tamaño de las unidades ni modificar su posición arrastrándolas.")}
            </p>
            <div className="buttonRow">
              <button className="primary" onClick={startBattle}>
                {l("Iniciar batalla")}
              </button>
              <button onClick={() => setIsBattleStartModalOpen(false)}>{l("Cancelar")}</button>
            </div>
          </div>
        </div>
      )}

      {victoryState && (
        <div className="modalBackdrop victoryBackdrop">
          <div className={`modalPanel victoryPanel ${victoryState.winnerTeam}`}>
            <div className="victoryEmblem">{l("Victoria")}</div>
            <div className="victoryContent">
              <h2>
                {language === "es"
                  ? `Gana el bando ${formatTeam(victoryState.winnerTeam)}`
                  : `${formatTeam(victoryState.winnerTeam)} side wins`}
              </h2>
              <p className="emptyText">
                {victoryState.reason === "surrender"
                  ? language === "es"
                    ? `El bando ${formatTeam(victoryState.defeatedTeam)} se ha rendido.`
                    : `${formatTeam(victoryState.defeatedTeam)} side surrendered.`
                  : language === "es"
                    ? `El bando ${formatTeam(victoryState.defeatedTeam)} se ha quedado sin unidades o tokens.`
                    : `${formatTeam(victoryState.defeatedTeam)} side has no units or tokens left.`}
              </p>
            </div>
            <button className="primary" onClick={resetSceneToStartMenu}>
              {l("Volver al menu de inicio")}
            </button>
          </div>
        </div>
      )}

      {pendingGridSize && (
        <div className="modalBackdrop" onMouseDown={() => setPendingGridSize(null)}>
          <div className="modalPanel" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Cambiar tamaño del tablero")}</h2>
              <button onClick={() => setPendingGridSize(null)}>{l("Cerrar")}</button>
            </div>
            <p className="warningText">
              {l("Al cambiar el tamaño del grid, las alturas fuera del nuevo límite y las unidades que no quepan en el mapa pueden eliminarse.")}
            </p>
            <p className="emptyText">
              {l("Tamaño actual:")} {grid.width}x{grid.height} · {l("Nuevo tamaño:")} {pendingGridSize.width}x{pendingGridSize.height}
            </p>
            <div className="buttonRow">
              <button className="primary" onClick={applyGridSize}>
                {l("Cambiar tamaño")}
              </button>
              <button onClick={() => setPendingGridSize(null)}>{l("Cancelar")}</button>
            </div>
          </div>
        </div>
      )}

      {isTokenCreatorOpen && (
        <div className="modalBackdrop" onMouseDown={() => setIsTokenCreatorOpen(false)}>
          <div className="modalPanel" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Crear token")}</h2>
              <button onClick={() => setTokenForm(randomTokenForm())}>{l("Aleatorio")}</button>
              <button onClick={() => setIsTokenCreatorOpen(false)}>{l("Cerrar")}</button>
            </div>
            <TokenForm form={tokenForm} language={language} nations={nations} savedSkins={savedSkins} skinAccessories={skinAccessories} onChange={setTokenForm} />
            <div className="buttonRow">
              <button className="primary" onClick={createToken}>
                {l("Crear token")}
              </button>
              <button onClick={() => setTokenForm(emptyTokenForm)}>{l("Limpiar")}</button>
            </div>
          </div>
        </div>
      )}

      {isNationCreatorOpen && (
        <div className="modalBackdrop" onMouseDown={() => setIsNationCreatorOpen(false)}>
          <div className="modalPanel" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{editingNationId ? l("Editar nación") : l("Crear nación")}</h2>
              <button onClick={() => setIsNationCreatorOpen(false)}>{l("Cerrar")}</button>
            </div>
            <label>
              {l("Nombre")}
              <input
                autoFocus
                value={nationForm.name}
                onChange={(event) => setNationForm((previous) => ({ ...previous, name: event.target.value }))}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveNation();
                }}
              />
            </label>
            <label className="fileControl" hidden>
              {l("Icono")}
              <input accept="image/png,image/jpeg,image/webp" type="file" onChange={(event) => updateNationIcon(event.target.files?.[0])} />
            </label>
            <div className="nationIconPreview" hidden>
              {nationForm.icon ? (
                <img className="nationIcon" src={nationForm.icon} alt="" />
              ) : (
                <span className="nationIcon placeholder">{getNationInitials(nationForm.name || "N")}</span>
              )}
              <span>{nationForm.icon ? l("Icono seleccionado") : l("Sin icono")}</span>
              {nationForm.icon && <button onClick={() => setNationForm((previous) => ({ ...previous, icon: null }))}>{l("Quitar")}</button>}
            </div>
            <div className="nationEraEditor">
              <div className="modalHeader">
                <h3>{l("Épocas")}</h3>
                <button type="button" onClick={addNationEra}>
                  {l("Añadir época")}
                </button>
              </div>
              {nationForm.eras.map((era) => (
                <div className="nationEraEditorRow" key={era.id}>
                  {era.flag ? (
                    <img className="nationIcon" src={era.flag} alt="" />
                  ) : (
                    <span className="nationIcon placeholder">{getNationInitials(nationForm.name || "N")}</span>
                  )}
                  <label>
                    {l("Año")}
                    <input value={era.year} onChange={(event) => updateNationEraYear(era.id, event.target.value)} />
                  </label>
                  <label className="fileControl compactFileControl">
                    {l("Bandera")}
                    <input
                      accept="image/png,image/jpeg,image/webp"
                      type="file"
                      onChange={(event) => updateNationEraFlag(era.id, event.target.files?.[0])}
                    />
                  </label>
                  {era.flag && (
                    <button
                      type="button"
                      onClick={() =>
                        setNationForm((previous) => ({
                          ...previous,
                          eras: previous.eras.map((currentEra) =>
                            currentEra.id === era.id ? { ...currentEra, flag: null, flagPath: null } : currentEra,
                          ),
                        }))
                      }
                    >
                      {l("Quitar")}
                    </button>
                  )}
                  <button className="danger" disabled={nationForm.eras.length <= 1} type="button" onClick={() => removeNationEra(era.id)}>
                    {l("Eliminar")}
                  </button>
                </div>
              ))}
            </div>
            <div className="buttonRow">
              <button className="primary" onClick={saveNation}>
                {editingNationId ? l("Guardar") : l("Crear nación")}
              </button>
              <button onClick={() => setNationForm(createEmptyNationForm())}>{l("Limpiar")}</button>
            </div>
          </div>
        </div>
      )}

      {savedModalUnit && (
        <div className="modalBackdrop" onMouseDown={() => setSavedUnitModalId(null)}>
          <div className="modalPanel unitDataModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Unidad guardada")}</h2>
              <button onClick={() => setSavedUnitModalId(null)}>{l("Cerrar")}</button>
            </div>

            <div className="unitTitle">
              <strong>
                {savedModalUnit.sizeX}x{savedModalUnit.sizeY} · {savedModalUnit.tokens.length} tokens
              </strong>
              <small>{l("Los cambios aquí solo modifican esta unidad de la lista.")}</small>
            </div>

            <label>
              {l("Filtro")}
              <select value={unitFilter} onChange={(event) => setUnitFilter(event.target.value as "TODOS" | TokenType)}>
                <option value="TODOS">{l("Todos")}</option>
                {tokenTypes.map((type) => (
                  <option key={type} value={type}>
                    {formatTokenType(type)}
                  </option>
                ))}
              </select>
            </label>

            <div className="summaryGrid">
              <span>
                    <strong>{savedUnitSummary.life}</strong>
                    {l("Vida")}
              </span>
              <span>
                    <strong>{savedUnitSummary.armor}</strong>
                    {l("Armadura")}
              </span>
              <span>
                    <strong>{savedUnitSummary.damage}</strong>
                    {l("Daño")}
              </span>
              <span>
                    <strong>{savedUnitSummary.aim}</strong>
                    {l("Alcance total")}
              </span>
              <span>
                    <strong>{savedUnitSummary.rangedDamage}</strong>
                    {l("Daño larga")}
              </span>
              <span>
                    <strong>{savedUnitSummary.meleeDamage}</strong>
                    {l("Daño cercana")}
              </span>
              <span>
                    <strong>{savedUnitSummary.rangedAim}</strong>
                    {l("Alcance largo")}
              </span>
              <span>
                    <strong>{savedUnitSummary.meleeAim}</strong>
                    {l("Alcance cercano")}
              </span>
            </div>

            <div className="listStack tokenListInUnit">
              {savedModalUnit.tokens
                .map((token, index) => ({ token, index }))
                .filter(({ token }) => unitFilter === "TODOS" || token.typeToken === unitFilter)
                .map(({ token, index }) => (
                  <div className="unitTokenRow" key={`${token.id}-${index}`}>
                    <div>
                      <strong>{token.nameToken}</strong>
                        <small>
                        {l("Vida")}: {token.currentLife}/{token.baseLife} · {l("Armadura")}: {formatTokenArmor(token)} ·{" "}
                        {formatTokenType(token.typeToken)}
                      </small>
                    </div>
                    <button
                      onClick={() =>
                        openTokenEditor({ token, scope: "savedUnit", unitId: savedModalUnit.id, tokenIndex: index })
                      }
                    >
                      {l("Editar")}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {modalUnit && (
        <div className="modalBackdrop" onMouseDown={() => setUnitModalId(null)}>
          <div className="modalPanel unitDataModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Unidad")}</h2>
              <button onClick={() => setUnitModalId(null)}>{l("Cerrar")}</button>
            </div>

            <div className="unitTitle">
              <strong>
                {l("Capa")} {modalUnit.layer + 1} · {modalUnit.sizeX}x{modalUnit.sizeY}
              </strong>
              <small>
                {modalUnit.tokens.length}/{maxTokensForUnit(modalUnit)} tokens · {l("Estamina")}{" "}
                {formatCompactNumber(modalUnit.currentStamina ?? modalUnit.maxStamina ?? DEFAULT_UNIT_STAMINA)}/
                {formatCompactNumber(modalUnit.maxStamina ?? DEFAULT_UNIT_STAMINA)}
                {modalUnit.maxAmmo > 0
                  ? ` · ${l("Municion")} ${formatCompactNumber(modalUnit.currentAmmo)}/${formatCompactNumber(modalUnit.maxAmmo)}`
                  : ""}
              </small>
            </div>

            <label>
              {l("Bando")}
              <div className="teamToggle" role="group" aria-label={l("Bando de la unidad")}>
                {teams.map((team) => (
                  <button
                    className={`teamButton ${team} ${modalUnit.team === team ? "active" : ""}`}
                    key={team}
                    onClick={() => updateSelectedUnitTeam(team)}
                    type="button"
                  >
                    {formatTeam(team)}
                  </button>
                ))}
              </div>
            </label>

            <div className="twoColumns">
              <label>
                {l("Estamina maxima")}
                <input
                  min="1"
                  step="0.5"
                  type="number"
                  value={modalUnit.maxStamina ?? DEFAULT_UNIT_STAMINA}
                  onChange={(event) => updateSelectedUnitMaxStamina(event.target.value)}
                />
              </label>
              <label>
                {l("Estamina actual")}
                <input
                  min="0"
                  max={modalUnit.maxStamina ?? DEFAULT_UNIT_STAMINA}
                  step="0.5"
                  type="number"
                  value={modalUnit.currentStamina ?? modalUnit.maxStamina ?? DEFAULT_UNIT_STAMINA}
                  onChange={(event) => updateSelectedUnitCurrentStamina(event.target.value)}
                />
              </label>
            </div>
            <div className="staminaBar" aria-label={l("Estamina")}>
              <span style={{ width: `${getUnitStaminaPercent(modalUnit)}%` }} />
            </div>

            {modalUnit.maxAmmo > 0 && (
              <>
                <div className="twoColumns">
                  <label>
                    {l("Municion maxima")}
                    <input readOnly value={formatCompactNumber(modalUnit.maxAmmo)} />
                  </label>
                  <label>
                    {l("Municion actual")}
                    <input
                      min="0"
                      max={modalUnit.maxAmmo}
                      step="1"
                      type="number"
                      value={modalUnit.currentAmmo}
                      onChange={(event) => updateSelectedUnitCurrentAmmo(event.target.value)}
                    />
                  </label>
                </div>
                <button onClick={() => setUnitAmmoToOneForTest(modalUnit.id)}>{l("Test municion 1")}</button>
              </>
            )}

            <div className="buttonRow">
              <button onClick={() => saveSelectedUnit(false)}>{l("Guardar")}</button>
              <button onClick={() => saveSelectedUnit(true)}>{l("Guardar copia")}</button>
              <button className="danger" onClick={removeSelectedUnit}>
                {l("Eliminar")}
              </button>
            </div>

            <label>
              {l("Filtro")}
              <select value={unitFilter} onChange={(event) => setUnitFilter(event.target.value as "TODOS" | TokenType)}>
                <option value="TODOS">{l("Todos")}</option>
                {tokenTypes.map((type) => (
                  <option key={type} value={type}>
                    {formatTokenType(type)}
                  </option>
                ))}
              </select>
            </label>

            <div className="summaryGrid">
              <span>
                    <strong>{selectedUnitSummary.life}</strong>
                    {l("Vida")}
              </span>
              <span>
                    <strong>{selectedUnitSummary.armor}</strong>
                    {l("Armadura")}
              </span>
              <span>
                    <strong>{selectedUnitSummary.damage}</strong>
                    {l("Daño")}
              </span>
              <span>
                    <strong>{selectedUnitSummary.aim}</strong>
                    {l("Alcance total")}
              </span>
              <span>
                    <strong>{selectedUnitSummary.rangedDamage}</strong>
                    {l("Daño larga")}
              </span>
              <span>
                    <strong>{selectedUnitSummary.meleeDamage}</strong>
                    {l("Daño cercana")}
              </span>
              <span>
                    <strong>{selectedUnitSummary.rangedAim}</strong>
                    {l("Alcance largo")}
              </span>
              <span>
                    <strong>{selectedUnitSummary.meleeAim}</strong>
                    {l("Alcance cercano")}
              </span>
            </div>

            <div className="listStack tokenListInUnit">
              {modalUnit.tokens
                .map((token, index) => ({ token, index }))
                .filter(({ token }) => unitFilter === "TODOS" || token.typeToken === unitFilter)
                .map(({ token, index }) => (
                  <div className="unitTokenRow" key={`${token.id}-${index}`}>
                    <div>
                      <strong>{token.nameToken}</strong>
                      <small>
                        {l("Vida")}: {token.currentLife}/{token.baseLife} · {l("Armadura")}: {formatTokenArmor(token)} ·{" "}
                        {formatTokenType(token.typeToken)}
                      </small>
                    </div>
                    <button
                      onClick={() =>
                        openTokenEditor({ token, scope: "boardUnit", unitId: modalUnit.id, tokenIndex: index })
                      }
                    >
                      {l("Editar")}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {moraleModalUnit && (
        <div className="modalBackdrop" onMouseDown={() => setMoraleModalUnitId(null)}>
          <div className="modalPanel moraleModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Moral")}</h2>
              <button onClick={() => setMoraleModalUnitId(null)}>{l("Cerrar")}</button>
            </div>
            <div className={`unitTitle selectedUnitTitle ${moraleModalUnit.team}`}>
              <strong>
                {formatTeam(moraleModalUnit.team)} · {l("Capa")} {moraleModalUnit.layer + 1} · {moraleModalUnit.sizeX}x{moraleModalUnit.sizeY}
              </strong>
              <small>
                {moraleModalUnit.tokens.length}/{maxTokensForUnit(moraleModalUnit)} tokens
              </small>
            </div>
            <label>
              {l("Moral")}
              <input
                min="0"
                max="100"
                type="number"
                value={moraleDraft}
                onChange={(event) => setMoraleDraft(event.target.value)}
              />
            </label>
            <input
              min="0"
              max="100"
              type="range"
              value={clampInteger(Number.parseInt(moraleDraft, 10), 0, 100, moraleModalUnit.morale ?? 100)}
              onChange={(event) => setMoraleDraft(event.target.value)}
            />
            <div className="moralePreview">
              <strong>{clampInteger(Number.parseInt(moraleDraft, 10), 0, 100, moraleModalUnit.morale ?? 100)}%</strong>
            </div>
            <div className="buttonRow">
              <button className="primary" onClick={saveMoraleDraft}>
                {l("Guardar")}
              </button>
              <button onClick={() => setMoraleModalUnitId(null)}>{l("Cancelar")}</button>
            </div>
          </div>
        </div>
      )}

      {editingToken && (
        <div className="modalBackdrop">
          <div className="modalPanel">
            <h2>
              {editingToken.scope === "template"
                ? l("Editar plantilla")
                : editingToken.scope === "savedUnit"
                  ? l("Editar token guardado")
                  : l("Editar token colocado")}
            </h2>
            <TokenForm form={editForm} language={language} nations={nations} savedSkins={savedSkins} skinAccessories={skinAccessories} onChange={setEditForm} includeCurrentValues />
            <p className="warningText">
              {editingToken.scope === "template"
                ? l("Los tokens colocados que no hayan sido editados dentro de una unidad se actualizarán con esta plantilla.")
                : editingToken.scope === "savedUnit"
                  ? l("Estos cambios afectan solo a este token dentro de la unidad guardada.")
                  : l("Estos cambios afectan solo a este token colocado.")}
            </p>
            <div className="buttonRow">
              <button className="primary" onClick={saveEditedToken}>
                {l("Guardar")}
              </button>
              <button onClick={() => setEditingToken(null)}>{l("Cancelar")}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function mergeLibraries(cloud: UserLibraryData, local: UserLibraryData): UserLibraryData {
  const mergedTokens = mergeById(cloud.tokens, local.tokens);
  const mergedSavedUnits = mergeById(cloud.savedUnits, local.savedUnits);
  const mergedNations = mergeById(cloud.nations, local.nations);

  if (
    mergedTokens.length === cloud.tokens.length &&
    mergedSavedUnits.length === cloud.savedUnits.length &&
    mergedNations.length === cloud.nations.length
  ) {
    return cloud;
  }

  return { tokens: mergedTokens, savedUnits: mergedSavedUnits, nations: mergedNations };
}

function mergeById<T extends { id: string }>(base: T[], extra: T[]): T[] {
  const ids = new Set(base.map((item) => item.id));
  const missing = extra.filter((item) => !ids.has(item.id));
  return missing.length === 0 ? base : [...base, ...missing];
}

function createEmptyNationForm(): NationFormData {
  return {
    name: "",
    icon: null,
    eras: [createEmptyNationEraForm()],
  };
}

function createEmptyNationEraForm(): NationEraFormData {
  return {
    id: createId(),
    year: "",
    flag: null,
    flagPath: null,
  };
}

function nationEraToForm(era: NationEraData): NationEraFormData {
  return {
    id: era.id,
    year: era.year,
    flag: era.flag,
    flagPath: era.flagPath,
  };
}

function buildNationFromForm(previousNation: NationData | null, nationName: string, form: NationFormData): NationData {
  const eras = form.eras
    .map((era) => ({
      id: era.id,
      year: era.year.trim(),
      flag: era.flag,
      flagPath: era.flagPath ?? null,
    }))
    .filter((era) => era.year);

  return {
    id: previousNation?.id ?? createId(),
    name: nationName,
    eras,
    icon: eras[0]?.flag ?? null,
    iconPath: eras[0]?.flagPath ?? null,
  };
}

function getNationEra(nation: NationData | null, eraId: string): NationEraData | null {
  if (!nation) return null;
  return nation.eras.find((era) => era.id === eraId) ?? nation.eras[0] ?? null;
}

function getNationDisplayEra(nation: NationData): NationEraData | null {
  return nation.eras[0] ?? null;
}

function getNationDisplayFlag(nation: NationData): string | null {
  return getNationDisplayEra(nation)?.flag ?? nation.icon ?? null;
}

function formatTokenNationEra(token: TokenData, nations: NationData[], l: (value: string) => string) {
  if (!token.nationId) return l("Sin nación");

  const nation = nations.find((item) => item.id === token.nationId);
  if (!nation) return l("Sin nación");

  const era = getNationEra(nation, token.nationEraId ?? "");
  return era ? `${nation.name} · ${era.year}` : nation.name;
}

function TokenForm({
  form,
  language,
  nations,
  savedSkins,
  skinAccessories,
  onChange,
  includeCurrentValues = false,
}: {
  form: TokenFormData;
  language: Language;
  nations: NationData[];
  savedSkins: SavedSkinData[];
  skinAccessories: SkinAccessoryData[];
  onChange: (form: TokenFormData) => void;
  includeCurrentValues?: boolean;
}) {
  const l = (value: string) => translateLiteral(value, language);
  const selectedNation = nations.find((nation) => nation.id === form.nationId) ?? null;
  const [isSkinPickerOpen, setIsSkinPickerOpen] = useState(false);
  const selectedSkin = savedSkins.find((skin) => skin.id === form.skinId) ?? null;
  // Vista previa de lo que la skin suma/resta a los valores base que hay escritos en el formulario.
  const skinPreviewStats = selectedSkin
    ? applySkinToBaseStats(
        {
          baseArmor: Number.parseInt(form.baseArmor, 10) || 0,
          currentArmor: Number.parseInt(form.currentArmor || form.baseArmor, 10) || 0,
          damage: Number.parseInt(form.damage, 10) || 0,
          speed: Number.parseInt(form.speed, 10) || 0,
          aim: Number.parseInt(form.aim, 10) || 0,
          useDice: form.useDice === "true",
        },
        getLiveSkinStats(selectedSkin, skinAccessories),
      )
    : null;

  function update(field: keyof TokenFormData, value: string) {
    onChange({ ...form, [field]: value });
  }

  function updateNation(nationId: string) {
    const nation = nations.find((item) => item.id === nationId) ?? null;
    onChange({ ...form, nationId, nationEraId: nation?.eras[0]?.id ?? "" });
  }

  function selectSkin(skinId: string) {
    onChange({ ...form, skinId });
    setIsSkinPickerOpen(false);
  }

  return (
    <div className="tokenForm">
      <label>
        {l("Nombre")}
        <input value={form.nameToken} onChange={(event) => update("nameToken", event.target.value)} />
      </label>
      <div className="twoColumns">
        <label>
          {l("Vida base")}
          <input value={form.baseLife} inputMode="numeric" onChange={(event) => update("baseLife", event.target.value)} />
        </label>
        {includeCurrentValues && (
          <label>
            {l("Vida actual")}
            <input
              value={form.currentLife}
              inputMode="numeric"
              onChange={(event) => update("currentLife", event.target.value)}
            />
          </label>
        )}
      </div>
      <div className="twoColumns">
        <label>
          {l("Armadura base")}
          <input
            value={form.baseArmor}
            inputMode="numeric"
            onChange={(event) => update("baseArmor", event.target.value)}
          />
        </label>
        {includeCurrentValues && (
          <label>
            {l("Armadura actual")}
            <input
              value={form.currentArmor}
              inputMode="numeric"
              onChange={(event) => update("currentArmor", event.target.value)}
            />
          </label>
        )}
      </div>
      <div className="twoColumns">
        <label>
          {l("Durabilidad armadura")}
          <input
            value={form.baseArmorDurability}
            inputMode="numeric"
            onChange={(event) => update("baseArmorDurability", event.target.value)}
          />
        </label>
      </div>
      <label className="diceToggle">
        <input
          type="checkbox"
          checked={form.useDice === "true"}
          onChange={(event) => update("useDice", event.target.checked ? "true" : "false")}
        />
        {l("Usar dados")}
      </label>
      {form.useDice === "true" ? (
        <div className="twoColumns">
          <label>
            {l("Cantidad de dados")}
            <input value={form.diceCount} inputMode="numeric" onChange={(event) => update("diceCount", event.target.value)} />
          </label>
          <label>
            {l("Caras por dado")}
            <input value={form.diceFaces} inputMode="numeric" onChange={(event) => update("diceFaces", event.target.value)} />
          </label>
        </div>
      ) : (
        <label>
          {l("Daño")}
          <input value={form.damage} inputMode="numeric" onChange={(event) => update("damage", event.target.value)} />
        </label>
      )}
      <div className="twoColumns">
        <label>
          {l("Alcance")}
          <input value={form.aim} inputMode="numeric" onChange={(event) => update("aim", event.target.value)} />
        </label>
        <label>
          {l("Velocidad")}
          <input value={form.speed} inputMode="numeric" onChange={(event) => update("speed", event.target.value)} />
        </label>
      </div>
      <label>
        {l("Puntería")}
        <input
          min="0"
          max="100"
          type="number"
          value={form.accuracy}
          onChange={(event) => update("accuracy", event.target.value)}
        />
      </label>
      <label>
        {l("Tipo")}
        <select value={form.typeToken} onChange={(event) => update("typeToken", event.target.value)}>
          {tokenTypes.map((type) => (
            <option key={type} value={type}>
              {formatTokenType(type)}
            </option>
          ))}
        </select>
      </label>
      <div className="twoColumns">
        <label>
          {l("Nación")}
          <select value={form.nationId} onChange={(event) => updateNation(event.target.value)}>
            <option value="">{l("Sin nación")}</option>
            {nations.map((nation) => (
              <option key={nation.id} value={nation.id}>
                {nation.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {l("Época")}
          <select
            disabled={!selectedNation || selectedNation.eras.length === 0}
            value={form.nationEraId}
            onChange={(event) => update("nationEraId", event.target.value)}
          >
            <option value="">{l("Sin época")}</option>
            {selectedNation?.eras.map((era) => (
              <option key={era.id} value={era.id}>
                {era.year}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="tokenFormSkinField">
        <strong>{l("Skin")}</strong>
        <div className="tokenFormSkinRow">
          {selectedSkin && (
            <SkinPreview className="tokenFormSkinPreview" looks={resolveSkinLooks(selectedSkin.entries, skinAccessories)} />
          )}
          <span className="tokenFormSkinName">
            {selectedSkin ? selectedSkin.name : l("Sin skin")}
            {selectedSkin && (
              <small className="tokenFormSkinStats">{formatSkinStats(getLiveSkinStats(selectedSkin, skinAccessories), l)}</small>
            )}
          </span>
          <button type="button" onClick={() => setIsSkinPickerOpen(true)}>
            {l("Elegir skin")}
          </button>
          {form.skinId && (
            <button type="button" onClick={() => selectSkin("")}>
              {l("Quitar")}
            </button>
          )}
        </div>
        {skinPreviewStats && (
          <div className="tokenFormSkinResult">
            <small>{l("Con la skin, el token tendra")}:</small>
            <span>
              {l("Armadura")} {skinPreviewStats.baseArmor}
              {formatSignedDelta(skinPreviewStats.skinModifiers?.baseArmor ?? 0)}
            </span>
            <span>
              {l("Daño")}{" "}
              {form.useDice === "true"
                ? `${form.diceCount || 0}d${form.diceFaces || 0}${skinPreviewStats.skinModifiers?.damage ? `+${skinPreviewStats.skinModifiers.damage}` : ""}`
                : skinPreviewStats.damage}
              {form.useDice !== "true" && formatSignedDelta(skinPreviewStats.skinModifiers?.damage ?? 0)}
            </span>
            <span>
              {l("Alcance")} {skinPreviewStats.aim}
              {formatSignedDelta(skinPreviewStats.skinModifiers?.aim ?? 0)}
            </span>
            <span>
              {l("Velocidad")} {skinPreviewStats.speed}
              {formatSignedDelta(skinPreviewStats.skinModifiers?.speed ?? 0)}
            </span>
          </div>
        )}
      </div>
      {isSkinPickerOpen && (
        <div className="modalBackdrop" onMouseDown={() => setIsSkinPickerOpen(false)}>
          <div className="modalPanel skinPickerModal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modalHeader">
              <h2>{l("Elegir skin")}</h2>
              <button onClick={() => setIsSkinPickerOpen(false)}>{l("Cerrar")}</button>
            </div>
            {savedSkins.length === 0 ? (
              <p className="emptyText">{l("No hay skins guardadas. Crea una en el creador de skins.")}</p>
            ) : (
              <div className="skinPickerGrid">
                {savedSkins.map((skin) => {
                  const looks = resolveSkinLooks(skin.entries, skinAccessories);
                  return (
                    <button
                      key={skin.id}
                      type="button"
                      className={`skinPickerItem${skin.id === form.skinId ? " selected" : ""}`}
                      onClick={() => selectSkin(skin.id)}
                    >
                      <SkinPreview className="skinPickerPreview" looks={looks} alt={skin.name} />
                      <strong>{skin.name}</strong>
                      <small className="skinPickerStats">{formatSkinStats(getLiveSkinStats(skin, skinAccessories), l)}</small>
                      <small>
                        {skin.entries.length} {l(skin.entries.length === 1 ? "accesorio" : "accesorios")}
                      </small>
                      {looks.length > 0 && (
                        <ul className="skinPickerAccessories">
                          {looks.map(({ key, name, variantName }) => (
                            <li key={key}>
                              {name}
                              {variantName && <span> · {variantName}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// "28+9" si no ha perdido armadura; si la ha perdido, actual/maxima: "15/28+9".
function formatTokenArmor(token: TokenData) {
  const max = formatWithSkin(token.baseArmor, token.skinModifiers?.baseArmor);
  return token.currentArmor === token.baseArmor ? max : `${token.currentArmor}/${max}`;
}

function formatSignedDelta(value: number) {
  if (!value) return "";
  return ` (${value > 0 ? "+" : ""}${value})`;
}

function setBrushHeight(grid: GridState, centerCell: Point, height: number, brushSize: number): GridState {
  const normalizedHeight = clampInteger(height, MIN_HEIGHT_VALUE, MAX_HEIGHT_VALUE, 0);
  const normalizedBrushSize = clampInteger(brushSize, 1, MAX_BRUSH_SIZE, 1);
  const startX = centerCell.x - Math.floor((normalizedBrushSize - 1) / 2);
  const startY = centerCell.y - Math.floor((normalizedBrushSize - 1) / 2);
  const minX = clamp(startX, 0, grid.width - 1);
  const maxX = clamp(startX + normalizedBrushSize - 1, 0, grid.width - 1);
  const minY = clamp(startY, 0, grid.height - 1);
  const maxY = clamp(startY + normalizedBrushSize - 1, 0, grid.height - 1);
  let didChange = false;
  const nextCells = grid.cells.slice();

  for (let x = minX; x <= maxX; x += 1) {
    let nextColumn = grid.cells[x];

    for (let y = minY; y <= maxY; y += 1) {
      if (!isCellInsideBrush(centerCell, { x, y }, normalizedBrushSize)) continue;
      if (nextColumn[y].height === normalizedHeight) continue;

      if (nextColumn === grid.cells[x]) nextColumn = grid.cells[x].slice();
      nextColumn[y] = { height: normalizedHeight };
      didChange = true;
    }

    nextCells[x] = nextColumn;
  }

  return didChange ? { ...grid, cells: nextCells } : grid;
}

function isCellInsideBrush(centerCell: Point, cell: Point, brushSize: number) {
  const radius = brushSize / 2;
  const distanceX = cell.x + 0.5 - (centerCell.x + 0.5);
  const distanceY = cell.y + 0.5 - (centerCell.y + 0.5);

  return Math.hypot(distanceX, distanceY) <= radius;
}

function renderCells(grid: GridState, range: VisibleGridRange) {
  const cells: Point[] = [];
  if (isEmptyRange(range)) return cells;

  const minX = clamp(range.minX, 0, grid.width - 1);
  const maxX = clamp(range.maxX, 0, grid.width - 1);
  const minY = clamp(range.minY, 0, grid.height - 1);
  const maxY = clamp(range.maxY, 0, grid.height - 1);
  if (maxX < minX || maxY < minY) return cells;

  for (let y = maxY; y >= minY; y -= 1) {
    for (let x = minX; x <= maxX; x += 1) {
      cells.push({ x, y });
    }
  }

  return cells;
}

function getFullVisibleGridRange(grid: Pick<GridState, "width" | "height">): VisibleGridRange {
  return {
    minX: 0,
    maxX: grid.width - 1,
    minY: 0,
    maxY: grid.height - 1,
  };
}

function getEmptyVisibleGridRange(): VisibleGridRange {
  return {
    minX: 0,
    maxX: -1,
    minY: 0,
    maxY: -1,
  };
}

function getMeasuredVisibleGridRange(
  grid: Pick<GridState, "width" | "height">,
  frame: HTMLElement,
  board: HTMLElement,
): VisibleGridRange {
  const frameRect = frame.getBoundingClientRect();
  const boardRect = board.getBoundingClientRect();
  const scaleX = board.offsetWidth > 0 ? boardRect.width / board.offsetWidth : 1;
  const scaleY = board.offsetHeight > 0 ? boardRect.height / board.offsetHeight : 1;

  if (frameRect.width <= 0 || frameRect.height <= 0 || scaleX <= 0 || scaleY <= 0) {
    return getFullVisibleGridRange(grid);
  }

  const styles = window.getComputedStyle(board);
  const contentLeft = boardRect.left + Number.parseFloat(styles.borderLeftWidth) * scaleX;
  const contentTop = boardRect.top + Number.parseFloat(styles.borderTopWidth) * scaleY;
  const contentWidth = grid.width * CELL_SIZE;
  const contentHeight = grid.height * CELL_SIZE;
  const visibleLeft = (frameRect.left - contentLeft) / scaleX;
  const visibleRight = (frameRect.right - contentLeft) / scaleX;
  const visibleTop = (frameRect.top - contentTop) / scaleY;
  const visibleBottom = (frameRect.bottom - contentTop) / scaleY;

  if (
    visibleRight < 0 ||
    visibleBottom < 0 ||
    visibleLeft > contentWidth ||
    visibleTop > contentHeight
  ) {
    return getEmptyVisibleGridRange();
  }

  const minX = clamp(Math.floor(visibleLeft / CELL_SIZE) - GRID_OVERSCAN_CELLS, 0, grid.width - 1);
  const maxX = clamp(Math.floor(visibleRight / CELL_SIZE) + GRID_OVERSCAN_CELLS, 0, grid.width - 1);
  const minVisibleRow = clamp(Math.floor(visibleTop / CELL_SIZE) - GRID_OVERSCAN_CELLS, 0, grid.height - 1);
  const maxVisibleRow = clamp(Math.floor(visibleBottom / CELL_SIZE) + GRID_OVERSCAN_CELLS, 0, grid.height - 1);

  return {
    minX,
    maxX,
    minY: grid.height - 1 - maxVisibleRow,
    maxY: grid.height - 1 - minVisibleRow,
  };
}

function unitIntersectsRange(unit: Pick<UnitData, "originCellX" | "originCellY" | "sizeX" | "sizeY">, range: VisibleGridRange) {
  if (isEmptyRange(range)) return false;

  return (
    unit.originCellX <= range.maxX &&
    unit.originCellX + unit.sizeX - 1 >= range.minX &&
    unit.originCellY <= range.maxY &&
    unit.originCellY + unit.sizeY - 1 >= range.minY
  );
}

function getClampedUnitOrigin(
  unit: Pick<UnitData, "sizeX" | "sizeY">,
  origin: Point,
  grid: Pick<GridState, "width" | "height">,
): Point {
  return {
    x: clampInteger(origin.x, 0, Math.max(0, grid.width - unit.sizeX), 0),
    y: clampInteger(origin.y, 0, Math.max(0, grid.height - unit.sizeY), 0),
  };
}

function getTeamVisibleCellKeys(grid: GridState, units: UnitData[], team: Team) {
  const visibleCells = new Set<string>();
  const teamUnits = units.filter((unit) => unit.team === team);

  teamUnits.forEach((unit) => {
    getUnitCells(unit).forEach((sourceCell) => {
      if (!isCellInsideGrid(sourceCell, grid)) return;

      const minX = clampInteger(sourceCell.x - UNIT_VISION_RADIUS, 0, grid.width - 1, 0);
      const maxX = clampInteger(sourceCell.x + UNIT_VISION_RADIUS, 0, grid.width - 1, 0);
      const minY = clampInteger(sourceCell.y - UNIT_VISION_RADIUS, 0, grid.height - 1, 0);
      const maxY = clampInteger(sourceCell.y + UNIT_VISION_RADIUS, 0, grid.height - 1, 0);

      for (let x = minX; x <= maxX; x += 1) {
        for (let y = minY; y <= maxY; y += 1) {
          const targetCell = { x, y };
          if (Math.hypot(targetCell.x - sourceCell.x, targetCell.y - sourceCell.y) > UNIT_VISION_RADIUS) continue;
          if (!hasLineOfSight(grid, sourceCell, targetCell)) continue;

          visibleCells.add(getCellKey(targetCell));
        }
      }
    });
  });

  return visibleCells;
}

function hasLineOfSight(grid: GridState, sourceCell: Point, targetCell: Point) {
  const lineCells = getLineCells(sourceCell, targetCell);

  return lineCells.every((cell, index) => {
    if (index === 0 || !isCellInsideGrid(cell, grid)) return true;
    if (cell.x === targetCell.x && cell.y === targetCell.y) return true;

    return grid.cells[cell.x][cell.y].height <= 3;
  });
}

function getMovementRoute(
  unit: UnitData,
  path: Point[],
  cursorCell: Point | null,
  grid: GridState,
  units: UnitData[],
) {
  const origin = { x: unit.originCellX, y: unit.originCellY };
  const confirmedPoints = [origin, ...path];
  const segments: MovementRouteSegment[] = [];

  for (let index = 0; index < confirmedPoints.length - 1; index += 1) {
    const start = confirmedPoints[index];
    const end = confirmedPoints[index + 1];
    if (arePointsEqual(start, end)) continue;

    segments.push({
      start,
      end,
      isValid: isMovementSegmentValid(unit, start, end, grid),
      isPreview: false,
    });
  }

  const lastPoint = confirmedPoints[confirmedPoints.length - 1];
  const points = [...confirmedPoints];
  if (cursorCell && !arePointsEqual(lastPoint, cursorCell)) {
    segments.push({
      start: lastPoint,
      end: cursorCell,
      isValid: isMovementSegmentValid(unit, lastPoint, cursorCell, grid),
      isPreview: true,
    });
    points.push(cursorCell);
  }

  return {
    points,
    segments,
    isValid: segments.every((segment) => segment.isValid),
  };
}

function getMovementRouteFromPoints(points: Point[], unit: UnitData, grid: GridState, units: UnitData[]) {
  const segments: MovementRouteSegment[] = [];

  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (arePointsEqual(start, end)) continue;

    segments.push({
      start,
      end,
      isValid: isMovementSegmentValid(unit, start, end, grid),
      isPreview: false,
    });
  }

  return {
    points,
    segments,
    isValid: segments.every((segment) => segment.isValid),
  };
}

function isMovementSegmentValid(unit: UnitData, start: Point, end: Point, grid: GridState) {
  if (start.x !== end.x && start.y !== end.y) return false;

  return getLineCells(start, end).every((origin) => {
    return canMoveUnitThroughCell(unit, origin, grid);
  });
}

function canMoveUnitThroughCell(unit: UnitData, origin: Point, grid: GridState) {
  const movedUnit = {
    ...unit,
    originCellX: origin.x,
    originCellY: origin.y,
  };

  return getUnitCells(movedUnit).every((cell) => {
    if (cell.x < 0 || cell.y < 0 || cell.x >= grid.width || cell.y >= grid.height) return false;
    return grid.cells[cell.x][cell.y].height <= 1;
  });
}

function getUnitsWithPendingDestinations(
  units: UnitData[],
  pendingRoutes: PendingMovementRoute[],
  ignoredUnitId: string,
) {
  return units.map((unit) => {
    if (unit.id === ignoredUnitId) return unit;

    const route = pendingRoutes.find((pendingRoute) => pendingRoute.unitId === unit.id);
    const destination = route?.points[route.points.length - 1];
    return destination ? { ...unit, originCellX: destination.x, originCellY: destination.y } : unit;
  });
}

function getUnitsWithAnimationCells(units: UnitData[], animationCells: Record<string, Point>) {
  return units.map((unit) => {
    const animationCell = animationCells[unit.id];
    return animationCell ? { ...unit, originCellX: animationCell.x, originCellY: animationCell.y } : unit;
  });
}

function getAttackRanges(
  unit: UnitData,
  summary: ReturnType<typeof summarizeTokens>,
  grid: GridState,
) {
  const center = getUnitCenter(unit, grid);
  const hasDepletedRangedAmmo = hasRangedTokens(unit) && !hasRangedAmmo(unit);
  const reducedRangedRadius = hasDepletedRangedAmmo ? getDisplayedAttackRadius(summary.rangedAim) : 0;
  const meleeAim = hasDepletedRangedAmmo
    ? Math.max(summary.meleeAim, RANGED_OUT_OF_AMMO_MELEE_RANGE)
    : summary.meleeAim;

  return {
    center,
    rangedRadius: hasDepletedRangedAmmo ? 0 : getDisplayedAttackRadius(summary.rangedAim),
    reducedRangedRadius,
    reducedRangedLabel: hasDepletedRangedAmmo ? "Sin municion: alcance reducido" : null,
    meleeRadius: getDisplayedAttackRadius(meleeAim),
  };
}

function getAttackIndicator(attacker: UnitData | null, target: UnitData, grid: GridState) {
  const targetCenter = getUnitCenter(target, grid);

  return {
    sourceCenter: attacker ? getUnitCenter(attacker, grid) : null,
    targetCenter,
    targetRadius: Math.max(CELL_SIZE * 0.42, Math.min(target.sizeX, target.sizeY) * CELL_SIZE * 0.36),
  };
}

function getAttackContributions(attackers: UnitData[], target: UnitData): GroupAttackContribution[] {
  return attackers.flatMap((attacker) => {
    if (attacker.team === target.team || attacker.layer !== target.layer) return [];

    const summary = summarizeTokens(attacker.tokens, "TODOS");
    const range = getTargetAttackRange(attacker, target, summary);
    if (!range) return [];

    const staminaMultiplier = getStaminaCombatMultiplier(attacker);
    const damage =
      (range === "melee" ? getUnitMeleeDamageEstimate(attacker, summary) : summary.rangedDamage) * staminaMultiplier;
    return damage > 0 ? [{ unit: attacker, range, damage }] : [];
  });
}

function rollAttackDamage(unit: UnitData, range: "melee" | "ranged") {
  const tokenType: TokenType = range === "melee" ? "ESPADACHIN" : "ARQUERO";
  const staminaMultiplier = getStaminaCombatMultiplier(unit);

  return unit.tokens.reduce((totalDamage, token) => {
    if (token.typeToken !== tokenType && !(range === "melee" && token.typeToken === "ARQUERO" && !hasRangedAmmo(unit))) {
      return totalDamage;
    }
    const accuracy = clamp((token.accuracy ?? 100) * staminaMultiplier, 0, 100);
    const didHit = Math.random() * 100 < accuracy;
    const baseDamage = token.useDice
      ? rollDice(token.diceCount, token.diceFaces) + getTokenDiceBonus(token)
      : token.damage;
    const damage = range === "melee" && token.typeToken === "ARQUERO"
      ? baseDamage * RANGED_OUT_OF_AMMO_DAMAGE_MULTIPLIER
      : baseDamage;
    return didHit ? totalDamage + damage * staminaMultiplier : totalDamage;
  }, 0);
}

function createAttackParticleEffects(
  contributions: GroupAttackContribution[],
  target: UnitData,
  grid: GridState,
): AttackParticleEffect[] {
  const targetCenter = getUnitCenter(target, grid);
  const targetRadius = Math.max(CELL_SIZE * 0.55, Math.min(target.sizeX, target.sizeY) * CELL_SIZE * 0.44);

  return contributions.map((contribution, index) => {
    const sourceCenter = getUnitCenter(contribution.unit, grid);
    const angle = Math.atan2(targetCenter.y - sourceCenter.y, targetCenter.x - sourceCenter.x);
    const sideOffset = ((index % 3) - 1) * Math.min(12, targetRadius * 0.22);
    const impactPoint = {
      x: targetCenter.x + Math.cos(angle + Math.PI / 2) * sideOffset,
      y: targetCenter.y + Math.sin(angle + Math.PI / 2) * sideOffset,
    };

    return {
      id: createId(),
      kind: contribution.range === "ranged" ? "dust" : "slash",
      target: impactPoint,
      angle: contribution.range === "ranged" ? (angle * 180) / Math.PI : 0,
      radius: targetRadius,
      particles:
        contribution.range === "ranged"
          ? createDustParticles(targetRadius)
          : createSlashParticles(targetRadius),
    };
  });
}

function createDustParticles(radius: number): AttackParticle[] {
  return Array.from({ length: 18 }, (_, index) => {
    const angle = randomRange(0, Math.PI * 2);
    const startDistance = randomRange(0, radius * 0.4);
    const travelDistance = randomRange(radius * 0.45, radius * 1.28);
    const size = randomRange(5, 13);

    return {
      id: createId(),
      x: Math.cos(angle) * startDistance,
      y: Math.sin(angle) * startDistance,
      dx: Math.cos(angle) * travelDistance,
      dy: Math.sin(angle) * travelDistance - randomRange(2, 11),
      size,
      delay: index * 15 + randomRange(0, 55),
      duration: randomRange(520, 830),
      rotation: randomRange(-80, 80),
    };
  });
}

function createSlashParticles(radius: number): AttackParticle[] {
  return Array.from({ length: 10 }, (_, index) => {
    return {
      id: createId(),
      x: randomRange(-radius * 0.42, radius * 0.18),
      y: randomRange(-radius * 0.2, radius * 0.2),
      dx: randomRange(radius * 0.34, radius * 0.82),
      dy: randomRange(-radius * 0.18, radius * 0.18),
      size: randomRange(3, 6),
      delay: index * 9 + randomRange(0, 28),
      duration: randomRange(280, 460),
      rotation: randomRange(-18, 18),
    };
  });
}

function isAttackTargetInRange(
  attacker: UnitData,
  target: UnitData,
  summary: ReturnType<typeof summarizeTokens>,
) {
  return target.team !== attacker.team && target.layer === attacker.layer && getTargetAttackRange(attacker, target, summary) !== null;
}

function getTargetAttackRange(
  attacker: UnitData,
  target: UnitData,
  summary: ReturnType<typeof summarizeTokens>,
): "melee" | "ranged" | null {
  const distance = distanceBetweenUnitCenters(attacker, target);
  const meleeAim = hasRangedTokens(attacker) && !hasRangedAmmo(attacker)
    ? Math.max(summary.meleeAim, RANGED_OUT_OF_AMMO_MELEE_RANGE)
    : summary.meleeAim;
  const meleeDamage = getUnitMeleeDamage(attacker, summary);

  if (meleeDamage > 0 && distance <= getEffectiveAttackRange(meleeAim)) return "melee";
  if (hasRangedAmmo(attacker) && summary.rangedDamage > 0 && distance <= getEffectiveAttackRange(summary.rangedAim)) return "ranged";
  return null;
}

function getEffectiveAttackRange(range: number) {
  return range + 0.5;
}

function getDisplayedAttackRadius(range: number) {
  return getEffectiveAttackRange(range) * CELL_SIZE;
}

function applyDamageToUnit(unit: UnitData, damage: number): UnitData {
  let remainingDamage = getArmorMitigatedDamage(unit, damage);
  const damagedTokens = unit.tokens.map((token) => {
    if (remainingDamage <= 0 || token.currentLife <= 0) return token;

    const appliedDamage = Math.min(token.currentLife, remainingDamage);
    remainingDamage -= appliedDamage;
    return { ...token, currentLife: token.currentLife - appliedDamage };
  });

  return {
    ...unit,
    tokens: consumeArmorDurability(damagedTokens, damage),
  };
}

function getArmorMitigatedDamage(unit: UnitData, damage: number) {
  if (damage <= 0) return 0;

  const livingArmoredTokens = unit.tokens.filter(
    (token) => token.currentLife > 0 && token.currentArmor > 0 && token.baseArmorDurability > 0,
  );
  const totalBaseLife = livingArmoredTokens.reduce((total, token) => total + token.baseLife, 0);
  const totalArmor = livingArmoredTokens.reduce((total, token) => total + token.currentArmor, 0);
  if (totalBaseLife <= 0 || totalArmor <= 0) return damage;

  const armorReduction = clamp(totalArmor / totalBaseLife, 0, 0.9);
  return damage * (1 - armorReduction);
}

function consumeArmorDurability(tokens: TokenData[], damage: number) {
  if (damage <= 0) return tokens;

  let wasConsumed = false;
  return tokens.map((token) => {
    if (wasConsumed || token.currentLife <= 0 || token.currentArmor <= 0 || token.baseArmorDurability <= 0) {
      return token;
    }

    wasConsumed = true;
    const nextDurability = Math.max(0, token.baseArmorDurability - 1);

    return {
      ...token,
      baseArmorDurability: nextDurability,
      currentArmor: nextDurability <= 0 ? 0 : token.currentArmor,
    };
  });
}

function getUnitLife(unit: UnitData) {
  return unit.tokens.reduce((total, token) => total + token.currentLife, 0);
}

function getRouteDistance(points: Point[]) {
  let distance = 0;

  for (let index = 0; index < points.length - 1; index += 1) {
    distance += distanceInMeters(points[index], points[index + 1]);
  }

  return distance;
}

function getRouteCellDistance(points: Point[]) {
  let distance = 0;

  for (let index = 0; index < points.length - 1; index += 1) {
    distance += distanceInCells(points[index], points[index + 1]);
  }

  return distance;
}

function subtractUnitStamina(unit: UnitData, cost: number) {
  return clampUnitStamina((unit.currentStamina ?? unit.maxStamina ?? DEFAULT_UNIT_STAMINA) - cost, unit);
}

function subtractUnitAmmo(unit: UnitData, cost: number) {
  return clampUnitAmmo((unit.currentAmmo ?? unit.maxAmmo ?? getBaseAmmoForTokens(unit.tokens)) - cost, unit);
}

function reconcileUnitAmmo(unit: UnitData, previousTokens: TokenData[]) {
  const previousMaxAmmo = getBaseAmmoForTokens(previousTokens);
  const maxAmmo = getBaseAmmoForTokens(unit.tokens);
  const currentAmmo = clampUnitAmmo((unit.currentAmmo ?? previousMaxAmmo) + (maxAmmo - previousMaxAmmo), { maxAmmo });

  return {
    ...unit,
    maxAmmo,
    currentAmmo,
  };
}

function recoverUnitStamina(unit: UnitData, recovery: number) {
  return clampUnitStamina((unit.currentStamina ?? unit.maxStamina ?? DEFAULT_UNIT_STAMINA) + recovery, unit);
}

function clampUnitStamina(value: number, unit: Pick<UnitData, "maxStamina">) {
  const maxStamina = Math.max(1, unit.maxStamina ?? DEFAULT_UNIT_STAMINA);
  return clamp(Math.round(clamp(value, 0, maxStamina) * 10) / 10, 0, maxStamina);
}

function getUnitStaminaPercent(unit: Pick<UnitData, "currentStamina" | "maxStamina">) {
  const maxStamina = Math.max(1, unit.maxStamina ?? DEFAULT_UNIT_STAMINA);
  return clamp(((unit.currentStamina ?? maxStamina) / maxStamina) * 100, 0, 100);
}

function getStaminaCombatMultiplier(unit: Pick<UnitData, "currentStamina" | "maxStamina">) {
  const staminaPercent = getUnitStaminaPercent(unit);
  return staminaPercent <= STAMINA_PENALTY_THRESHOLD_PERCENT ? STAMINA_PENALTY_THRESHOLD_PERCENT / 100 : 1;
}

function clampUnitAmmo(value: number, unit: Pick<UnitData, "maxAmmo">) {
  const maxAmmo = Math.max(0, unit.maxAmmo ?? 0);
  return clamp(Math.round(clamp(value, 0, maxAmmo) * 10) / 10, 0, maxAmmo);
}

function hasRangedTokens(unit: Pick<UnitData, "tokens">) {
  return unit.tokens.some((token) => token.typeToken === "ARQUERO");
}

function hasRangedAmmo(unit: Pick<UnitData, "currentAmmo" | "maxAmmo" | "tokens">) {
  if (!hasRangedTokens(unit)) return false;
  return (unit.currentAmmo ?? unit.maxAmmo ?? getBaseAmmoForTokens(unit.tokens)) > 0;
}

function getUnitMeleeDamage(unit: UnitData, summary: ReturnType<typeof summarizeTokens>) {
  const outOfAmmoRangedDamage =
    hasRangedTokens(unit) && !hasRangedAmmo(unit)
      ? summary.rangedDamage * RANGED_OUT_OF_AMMO_DAMAGE_MULTIPLIER
      : 0;

  return summary.meleeDamage + outOfAmmoRangedDamage;
}

function getUnitMeleeDamageEstimate(unit: UnitData, summary: ReturnType<typeof summarizeTokens>) {
  const outOfAmmoRangedDamage =
    hasRangedTokens(unit) && !hasRangedAmmo(unit)
      ? summary.rangedDamage * RANGED_OUT_OF_AMMO_DAMAGE_MULTIPLIER
      : 0;

  return summary.meleeDamage + outOfAmmoRangedDamage;
}

function recoverRestingUnitStamina(
  units: UnitData[],
  unitsBeforeAttack: UnitData[],
  attackerIds: string[],
  movedUnitIds: string[],
  attackedUnitIds: string[],
  activeTeam: Team,
) {
  const attackerIdSet = new Set(attackerIds);

  return units.map((unit) => {
    const previousUnit = unitsBeforeAttack.find((item) => item.id === unit.id);
    const movedByRoute = movedUnitIds.includes(unit.id);
    const movedByMorale = previousUnit ? !isSameUnitPosition(previousUnit, unit) : false;
    const attacked = attackerIdSet.has(unit.id) || attackedUnitIds.includes(unit.id);

    if (unit.team !== activeTeam || movedByRoute || movedByMorale || attacked) return unit;

    const currentStamina = recoverUnitStamina(unit, STAMINA_RECOVERY_PER_REST_TURN);
    return currentStamina === unit.currentStamina ? unit : { ...unit, currentStamina };
  });
}

function easeInOut(progress: number) {
  return progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
}

function getLineCells(start: Point, end: Point) {
  const cells: Point[] = [];
  let x = start.x;
  let y = start.y;
  const deltaX = Math.abs(end.x - start.x);
  const deltaY = Math.abs(end.y - start.y);
  const stepX = start.x < end.x ? 1 : -1;
  const stepY = start.y < end.y ? 1 : -1;
  let error = deltaX - deltaY;

  while (true) {
    cells.push({ x, y });
    if (x === end.x && y === end.y) break;

    const doubledError = error * 2;
    if (doubledError > -deltaY) {
      error -= deltaY;
      x += stepX;
    }
    if (doubledError < deltaX) {
      error += deltaX;
      y += stepY;
    }
  }

  return cells;
}

function mergeRevealedCells(previous: Record<Team, string[]>, team: Team, visibleCells: Set<string>) {
  if (visibleCells.size === 0) return previous;

  const currentCells = new Set(previous[team]);
  let didChange = false;
  visibleCells.forEach((cellKey) => {
    if (currentCells.has(cellKey)) return;

    currentCells.add(cellKey);
    didChange = true;
  });

  return didChange ? { ...previous, [team]: [...currentCells] } : previous;
}

function isUnitVisibleInBattle(
  unit: Pick<UnitData, "team" | "originCellX" | "originCellY" | "sizeX" | "sizeY">,
  isBattleStarted: boolean,
  activeTeam: Team,
  visibleCells: Set<string>,
) {
  if (!isBattleStarted || unit.team === activeTeam) return true;

  return getUnitCells(unit).some((cell) => visibleCells.has(getCellKey(cell)));
}

function isCellOnFogEdge(cell: Point, visibleCells: Set<string>, grid: Pick<GridState, "width" | "height">) {
  const neighbors = [
    { x: cell.x - 1, y: cell.y - 1 },
    { x: cell.x, y: cell.y - 1 },
    { x: cell.x + 1, y: cell.y - 1 },
    { x: cell.x - 1, y: cell.y },
    { x: cell.x + 1, y: cell.y },
    { x: cell.x - 1, y: cell.y + 1 },
    { x: cell.x, y: cell.y + 1 },
    { x: cell.x + 1, y: cell.y + 1 },
  ];

  return neighbors.some((neighbor) => isCellInsideGrid(neighbor, grid) && !visibleCells.has(getCellKey(neighbor)));
}

function getCellKey(cell: Point) {
  return `${cell.x}:${cell.y}`;
}

function isCellInsideGrid(cell: Point, grid: Pick<GridState, "width" | "height">) {
  return cell.x >= 0 && cell.y >= 0 && cell.x < grid.width && cell.y < grid.height;
}

function isEmptyRange(range: VisibleGridRange) {
  return range.maxX < range.minX || range.maxY < range.minY;
}

function areRangesEqual(first: VisibleGridRange, second: VisibleGridRange) {
  return first.minX === second.minX && first.maxX === second.maxX && first.minY === second.minY && first.maxY === second.maxY;
}

function arePointsEqual(first: Point | null, second: Point | null) {
  if (!first || !second) return first === second;
  return first.x === second.x && first.y === second.y;
}

type BoardPointerEvent = Pick<React.MouseEvent<HTMLDivElement> | DragEvent<HTMLDivElement>, "currentTarget" | "clientX" | "clientY">;

function getCellFromBoardEvent(event: BoardPointerEvent, grid: GridState): Point | null {
  return getBoardPointerFromEvent(event, grid)?.cell ?? null;
}

function getBoardPointerFromEvent(event: BoardPointerEvent, grid: GridState): { cell: Point; position: Point } | null {
  return getBoardPointerFromClient(event.currentTarget, event.clientX, event.clientY, grid);
}

function getBoardPointerFromClient(
  element: HTMLElement,
  clientX: number,
  clientY: number,
  grid: GridState,
): { cell: Point; position: Point } | null {
  const rect = element.getBoundingClientRect();
  const styles = window.getComputedStyle(element);
  const scaleX = rect.width / element.offsetWidth;
  const scaleY = rect.height / element.offsetHeight;
  const borderLeft = Number.parseFloat(styles.borderLeftWidth) * scaleX;
  const borderTop = Number.parseFloat(styles.borderTopWidth) * scaleY;
  const borderRight = Number.parseFloat(styles.borderRightWidth) * scaleX;
  const borderBottom = Number.parseFloat(styles.borderBottomWidth) * scaleY;
  const contentWidth = rect.width - borderLeft - borderRight;
  const contentHeight = rect.height - borderTop - borderBottom;
  const relativeX = clientX - rect.left - borderLeft;
  const relativeY = clientY - rect.top - borderTop;

  if (relativeX < 0 || relativeY < 0 || relativeX > contentWidth || relativeY > contentHeight) return null;

  const unscaledX = relativeX / scaleX;
  const unscaledY = relativeY / scaleY;

  return {
    cell: {
      x: Math.min(grid.width - 1, Math.floor((relativeX / contentWidth) * grid.width)),
      y: Math.min(grid.height - 1, grid.height - 1 - Math.floor((relativeY / contentHeight) * grid.height)),
    },
    position: {
      x: clamp(unscaledX, 0, grid.width * CELL_SIZE),
      y: clamp(unscaledY, 0, grid.height * CELL_SIZE),
    },
  };
}

function getCellCenter(cell: Point, grid: GridState): Point {
  return {
    x: (cell.x + 0.5) * CELL_SIZE,
    y: (grid.height - cell.y - 0.5) * CELL_SIZE,
  };
}

function getUnitCenter(unit: Pick<UnitData, "originCellX" | "originCellY" | "sizeX" | "sizeY">, grid: GridState): Point {
  return {
    x: (unit.originCellX + unit.sizeX / 2) * CELL_SIZE,
    y: (grid.height - unit.originCellY - unit.sizeY / 2) * CELL_SIZE,
  };
}

function distanceBetweenUnitCenters(
  first: Pick<UnitData, "originCellX" | "originCellY" | "sizeX" | "sizeY">,
  second: Pick<UnitData, "originCellX" | "originCellY" | "sizeX" | "sizeY">,
) {
  const firstCenter = {
    x: first.originCellX + first.sizeX / 2,
    y: first.originCellY + first.sizeY / 2,
  };
  const secondCenter = {
    x: second.originCellX + second.sizeX / 2,
    y: second.originCellY + second.sizeY / 2,
  };

  return Math.hypot(firstCenter.x - secondCenter.x, firstCenter.y - secondCenter.y) * METERS_PER_CELL;
}

function distanceInMeters(start: Point, end: Point) {
  return Math.hypot(end.x - start.x, end.y - start.y) * METERS_PER_CELL;
}

function formatMeters(value: number) {
  const roundedValue = Number.isInteger(value) ? value.toString() : value.toFixed(1);
  return `${roundedValue} m`;
}

function formatCompactNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function getFitZoom(grid: GridState, frameSize: { width: number; height: number }) {
  if (frameSize.width <= 0 || frameSize.height <= 0) return 1;

  const gridWidth = grid.width * CELL_SIZE + 4;
  const gridHeight = grid.height * CELL_SIZE + 4;
  const usableWidth = Math.max(1, frameSize.width - 32);
  const usableHeight = Math.max(1, frameSize.height - 32);

  return clamp(Math.min(usableWidth / gridWidth, usableHeight / gridHeight), 0.08, 1);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function randomRange(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function clampInteger(value: number, min: number, max: number, fallback: number) {
  return Math.trunc(clamp(Number.isFinite(value) ? value : fallback, min, max));
}

function getHeightColor(height: number, alpha = 0.72) {
  if (height <= MIN_HEIGHT_VALUE) return hexToRgba("#005bbb", alpha);

  const heightColors = [
    "#2fb344",
    "#f6d743",
    "#f28c28",
    "#d7263d",
    "#a23ab7",
    "#574ae2",
    "#1d70b8",
    "#00a6a6",
    "#8f6f1d",
    "#2f3542",
  ];

  return hexToRgba(heightColors[clampInteger(height, 0, MAX_HEIGHT_VALUE, 0)], alpha);
}

function hexToRgba(hexColor: string, alpha: number) {
  const red = Number.parseInt(hexColor.slice(1, 3), 16);
  const green = Number.parseInt(hexColor.slice(3, 5), 16);
  const blue = Number.parseInt(hexColor.slice(5, 7), 16);

  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function getOpposingTeam(team: Team): Team {
  return team === "blue" ? "green" : "blue";
}

function getDefeatedTeam(units: UnitData[]): Team | null {
  const defeatedTeams = teams.filter((team) => {
    const teamUnits = units.filter((unit) => unit.team === team);
    const livingTokens = teamUnits.reduce(
      (total, unit) => total + unit.tokens.filter((token) => token.currentLife > 0).length,
      0,
    );

    return teamUnits.length === 0 || livingTokens === 0;
  });

  return defeatedTeams.length === 1 ? defeatedTeams[0] : null;
}

function initializeUnitMorale(unit: UnitData): UnitData {
  return {
    ...unit,
    morale: 100,
    initialTokenCount: Math.max(1, getLivingTokenCount(unit)),
    appliedMoraleLossThresholds: [],
    moraleRouted: false,
  };
}

function getLivingTokenCount(unit: Pick<UnitData, "tokens">) {
  return unit.tokens.filter((token) => token.currentLife > 0).length;
}

function getTeamLivingTokenCounts(units: UnitData[]): Record<Team, number> {
  return {
    blue: units
      .filter((unit) => unit.team === "blue")
      .reduce((total, unit) => total + getLivingTokenCount(unit), 0),
    green: units
      .filter((unit) => unit.team === "green")
      .reduce((total, unit) => total + getLivingTokenCount(unit), 0),
  };
}

function addMoraleBonus(bonuses: Map<string, number>, unitId: string, bonus: number) {
  bonuses.set(unitId, Math.max(bonuses.get(unitId) ?? 0, bonus));
}

function addMoralePenalty(penalties: Map<string, number>, unitId: string, penalty: number) {
  penalties.set(unitId, Math.max(penalties.get(unitId) ?? 0, penalty));
}

function addMoraleReason(reasons: Map<string, MoraleReasonLog[]>, unitId: string, delta: number, text: string) {
  reasons.set(unitId, [...(reasons.get(unitId) ?? []), { delta, text }]);
}

function getAppliedMoraleReasons(reasons: MoraleReasonLog[], appliedBonus: number, appliedPenalty: number) {
  return reasons
    .filter((reason) => {
      if (reason.delta > 0) return reason.delta === appliedBonus;
      if (reason.delta < 0) return Math.abs(reason.delta) === appliedPenalty;
      return false;
    })
    .map((reason) => reason.text);
}

function formatAttackDebugLog(
  unitsBeforeAttack: UnitData[],
  attackResult: AttackResolutionResult,
  moraleResult: MoraleResolutionResult,
  finalUnits: UnitData[],
) {
  const finalUnitsById = new Map(finalUnits.map((unit) => [unit.id, unit]));
  const afterAttackUnitsById = new Map(attackResult.nextBoardUnits.map((unit) => [unit.id, unit]));
  const beforeUnitsById = new Map(unitsBeforeAttack.map((unit) => [unit.id, unit]));
  const lines = [
    "LOG DE ATAQUE",
    "",
    "Objetivos:",
    ...formatAttackTargets(attackResult, unitsBeforeAttack),
    "",
    "Moral modificada:",
    ...formatMoraleChanges(moraleResult.moraleChanges, unitsBeforeAttack, finalUnitsById),
    "",
    "Estamina modificada:",
    ...formatStaminaChanges(unitsBeforeAttack, finalUnits, attackResult),
    "",
    "Municion modificada:",
    ...formatAmmoChanges(unitsBeforeAttack, finalUnits),
    "",
    "Unidades movidas por moral:",
    ...formatMovedUnits(unitsBeforeAttack, finalUnits),
    "",
    "Vidas actuales de todas las unidades:",
    ...formatUnitLives(unitsBeforeAttack, finalUnits, attackResult.destroyedUnits),
    "",
    "Tokens eliminados:",
    ...formatEliminatedTokens(unitsBeforeAttack, afterAttackUnitsById, attackResult.destroyedUnits),
    "",
    "Unidades eliminadas:",
    ...formatDestroyedUnits(attackResult.destroyedUnits),
    "",
    "Posiciones finales:",
    ...formatFinalPositions(finalUnits, beforeUnitsById),
  ];

  return lines.join("\n");
}

function formatAttackTargets(attackResult: AttackResolutionResult, unitsBeforeAttack: UnitData[]) {
  if (attackResult.targetResults.length === 0) return ["- Sin objetivos resueltos."];

  return attackResult.targetResults.map((targetResult) => {
    const beforeUnit = unitsBeforeAttack.find((unit) => unit.id === targetResult.targetId);
    const unitText = beforeUnit ? formatUnitLabel(beforeUnit) : `Unidad ${formatTeam(targetResult.targetTeam)}`;
    return `- ${unitText}: ${targetResult.damage} de dano${targetResult.wasDestroyed ? " (unidad eliminada)" : ""}.`;
  });
}

function formatMoraleChanges(
  moraleChanges: MoraleChangeLog[],
  unitsBeforeAttack: UnitData[],
  finalUnitsById: Map<string, UnitData>,
) {
  if (moraleChanges.length === 0) return ["- Sin cambios de moral."];

  return moraleChanges.map((change) => {
    const unit = finalUnitsById.get(change.unitId) ?? unitsBeforeAttack.find((item) => item.id === change.unitId);
    const unitText = unit ? formatUnitLabel(unit) : `Unidad ${formatTeam(change.team)}`;
    const reasons = change.reasons.length > 0 ? ` Motivos: ${change.reasons.join("; ")}.` : "";
    return `- ${unitText}: ${change.previousMorale}% -> ${change.nextMorale}%. Equipo: ${formatTeam(change.team)}.${reasons}`;
  });
}

function formatStaminaChanges(unitsBeforeAttack: UnitData[], finalUnits: UnitData[], attackResult: AttackResolutionResult) {
  const attackerIdSet = new Set(attackResult.attackerIds);
  const changedUnits = finalUnits.filter((unit) => {
    const previousUnit = unitsBeforeAttack.find((item) => item.id === unit.id);
    if (!previousUnit) return false;
    return previousUnit.currentStamina !== unit.currentStamina;
  });
  if (changedUnits.length === 0) return ["- Sin cambios de estamina."];

  return changedUnits.map((unit) => {
    const previousUnit = unitsBeforeAttack.find((item) => item.id === unit.id) ?? unit;
    const reasons = [
      attackerIdSet.has(unit.id) ? `ataque -${STAMINA_ATTACK_COST}` : null,
      unit.currentStamina > previousUnit.currentStamina ? `descanso +${STAMINA_RECOVERY_PER_REST_TURN}` : null,
    ].filter((reason): reason is string => Boolean(reason));

    return `- ${formatUnitLabel(unit)}: ${formatCompactNumber(previousUnit.currentStamina)} -> ${formatCompactNumber(
      unit.currentStamina,
    )}. Equipo: ${formatTeam(unit.team)}.${reasons.length > 0 ? ` Motivos: ${reasons.join("; ")}.` : ""}`;
  });
}

function formatAmmoChanges(unitsBeforeAttack: UnitData[], finalUnits: UnitData[]) {
  const changedUnits = finalUnits.filter((unit) => {
    const previousUnit = unitsBeforeAttack.find((item) => item.id === unit.id);
    if (!previousUnit) return false;
    return previousUnit.currentAmmo !== unit.currentAmmo || previousUnit.maxAmmo !== unit.maxAmmo;
  });
  if (changedUnits.length === 0) return ["- Sin cambios de municion."];

  return changedUnits.map((unit) => {
    const previousUnit = unitsBeforeAttack.find((item) => item.id === unit.id) ?? unit;
    return `- ${formatUnitLabel(unit)}: ${formatCompactNumber(previousUnit.currentAmmo)}/${formatCompactNumber(
      previousUnit.maxAmmo,
    )} -> ${formatCompactNumber(unit.currentAmmo)}/${formatCompactNumber(unit.maxAmmo)}. Equipo: ${formatTeam(unit.team)}.`;
  });
}

function formatMovedUnits(unitsBeforeAttack: UnitData[], finalUnits: UnitData[]) {
  const movedUnits = finalUnits.filter((unit) => {
    const previousUnit = unitsBeforeAttack.find((item) => item.id === unit.id);
    return previousUnit && !isSameUnitPosition(previousUnit, unit);
  });
  if (movedUnits.length === 0) return ["- Ninguna unidad movida."];

  return movedUnits.map((unit) => {
    const previousUnit = unitsBeforeAttack.find((item) => item.id === unit.id);
    return `- ${formatUnitLabel(unit)}: ${formatUnitPosition(previousUnit ?? unit)} -> ${formatUnitPosition(unit)}.`;
  });
}

function formatUnitLives(unitsBeforeAttack: UnitData[], finalUnits: UnitData[], destroyedUnits: UnitData[]) {
  const livingLines = finalUnits.map((unit) => {
    const previousUnit = unitsBeforeAttack.find((item) => item.id === unit.id);
    const previousLife = previousUnit ? getUnitLife(previousUnit) : getUnitLife(unit);
    return `- ${formatUnitLabel(unit)}: ${previousLife} -> ${getUnitLife(unit)} PV.`;
  });
  const destroyedLines = destroyedUnits.map((unit) => `- ${formatUnitLabel(unit)}: ${getUnitLife(unit)} -> 0 PV (eliminada).`);

  return [...livingLines, ...destroyedLines];
}

function formatEliminatedTokens(
  unitsBeforeAttack: UnitData[],
  afterAttackUnitsById: Map<string, UnitData>,
  destroyedUnits: UnitData[],
) {
  const destroyedUnitIds = new Set(destroyedUnits.map((unit) => unit.id));
  const tokenLines = unitsBeforeAttack.flatMap((previousUnit) => {
    const nextUnit = afterAttackUnitsById.get(previousUnit.id);
    return previousUnit.tokens.flatMap((previousToken, index) => {
      if (previousToken.currentLife <= 0) return [];

      const nextToken = nextUnit?.tokens[index] ?? null;
      const isEliminated = destroyedUnitIds.has(previousUnit.id) || !nextToken || nextToken.currentLife <= 0;
      if (!isEliminated) return [];

      return [
        `- ${previousToken.nameToken || "Token"} en ${formatUnitLabel(previousUnit)}: ${previousToken.currentLife} -> 0 PV.`,
      ];
    });
  });

  return tokenLines.length > 0 ? tokenLines : ["- Ningun token eliminado."];
}

function formatDestroyedUnits(destroyedUnits: UnitData[]) {
  if (destroyedUnits.length === 0) return ["- Ninguna unidad eliminada."];

  return destroyedUnits.map((unit) => `- ${formatUnitLabel(unit)}. Equipo: ${formatTeam(unit.team)}.`);
}

function formatFinalPositions(finalUnits: UnitData[], beforeUnitsById: Map<string, UnitData>) {
  if (finalUnits.length === 0) return ["- No quedan unidades en el tablero."];

  return finalUnits.map((unit) => {
    const previousUnit = beforeUnitsById.get(unit.id);
    const prefix = previousUnit && !isSameUnitPosition(previousUnit, unit) ? "nueva posicion" : "posicion";
    return `- ${formatUnitLabel(unit)}: ${prefix} ${formatUnitPosition(unit)}.`;
  });
}

function formatUnitLabel(unit: UnitData) {
  const tokenName = unit.tokens.find((token) => token.nameToken.trim())?.nameToken.trim();
  return `${formatTeam(unit.team)} ${tokenName ? `"${tokenName}" ` : ""}${unit.sizeX}x${unit.sizeY} (${unit.id.slice(0, 8)})`;
}

function formatUnitPosition(unit: Pick<UnitData, "originCellX" | "originCellY" | "layer">) {
  return `x:${unit.originCellX}, y:${unit.originCellY}, capa:${unit.layer + 1}`;
}

function isSameUnitPosition(
  first: Pick<UnitData, "originCellX" | "originCellY" | "layer">,
  second: Pick<UnitData, "originCellX" | "originCellY" | "layer">,
) {
  return first.originCellX === second.originCellX && first.originCellY === second.originCellY && first.layer === second.layer;
}

function getNearestWallRoute(unit: UnitData, grid: GridState, units: UnitData[]): Point[] {
  const origin = { x: unit.originCellX, y: unit.originCellY };
  if (isUnitAtWall(unit, grid)) return [origin];

  const queue: Point[] = [origin];
  const visited = new Set([getCellKey(origin)]);
  const previousByCell = new Map<string, Point | null>([[getCellKey(origin), null]]);
  const directions = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    const currentUnit = { ...unit, originCellX: current.x, originCellY: current.y };

    if (!arePointsEqual(current, origin) && isUnitAtWall(currentUnit, grid)) {
      return reconstructRoute(current, previousByCell);
    }

    directions.forEach((direction) => {
      const next = { x: current.x + direction.x, y: current.y + direction.y };
      const nextKey = getCellKey(next);
      if (visited.has(nextKey)) return;

      const nextUnit = { ...unit, originCellX: next.x, originCellY: next.y };
      if (!canPlaceUnit(nextUnit, grid, units, unit.id)) return;

      visited.add(nextKey);
      previousByCell.set(nextKey, current);
      queue.push(next);
    });
  }

  return [origin];
}

function isUnitAtWall(unit: Pick<UnitData, "originCellX" | "originCellY" | "sizeX" | "sizeY">, grid: GridState) {
  return (
    unit.originCellX <= 0 ||
    unit.originCellY <= 0 ||
    unit.originCellX + unit.sizeX >= grid.width ||
    unit.originCellY + unit.sizeY >= grid.height
  );
}

function reconstructRoute(destination: Point, previousByCell: Map<string, Point | null>) {
  const route: Point[] = [];
  let current: Point | null = destination;

  while (current) {
    route.unshift(current);
    current = previousByCell.get(getCellKey(current)) ?? null;
  }

  return route;
}

function formatTeam(team: Team) {
  if (getInitialLanguage() === "en") return team === "blue" ? "Blue" : "Green";
  return team === "blue" ? "Azul" : "Verde";
}

function formatLogAction(action: BattleLogAction, l: (s: string) => string): string {
  switch (action) {
    case "initial_position": return l("Posición inicial");
    case "battle_start": return l("Batalla iniciada");
    case "turn_start": return l("Inicio de turno");
    case "movement": return l("Movimiento");
    case "attack": return l("Ataque");
    case "surrender": return l("Rendición");
    case "victory": return l("Victoria");
    default: return action;
  }
}

function renderSnapshotToHtml(snapshot: BattleSnapshot): string {
  const cellSize = 6;
  const width = snapshot.gridWidth * cellSize;
  const height = snapshot.gridHeight * cellSize;

  let gridLines = "";
  for (let x = 0; x <= snapshot.gridWidth; x++) {
    gridLines += `<line x1="${x * cellSize}" y1="0" x2="${x * cellSize}" y2="${height}" stroke="rgba(52,67,77,0.35)" stroke-width="0.3"/>`;
  }
  for (let y = 0; y <= snapshot.gridHeight; y++) {
    gridLines += `<line x1="0" y1="${y * cellSize}" x2="${width}" y2="${y * cellSize}" stroke="rgba(52,67,77,0.35)" stroke-width="0.3"/>`;
  }

  const unitRects = snapshot.boardUnits.map((unit) => {
    const color = unit.team === "blue" ? "#2f6f8f" : "#2e8a57";
    const x = unit.originCellX * cellSize;
    const y = unit.originCellY * cellSize;
    const w = unit.sizeX * cellSize;
    const h = unit.sizeY * cellSize;
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}" opacity="0.7" stroke="#fff" stroke-width="0.5"/>`;
  }).join("");

  return `<svg width="${Math.min(width, 400)}" height="${Math.min(height, 400)}" viewBox="0 0 ${width} ${height}" style="border:1px solid #ccc;border-radius:4px;"><rect width="${width}" height="${height}" fill="#c8d6c0"/>${gridLines}${unitRects}</svg>`;
}

function BattleSnapshotView({ snapshot }: { snapshot: BattleSnapshot }) {
  const cellSize = 6;
  const width = snapshot.gridWidth * cellSize;
  const height = snapshot.gridHeight * cellSize;
  const svgWidth = Math.min(width, 400);
  const svgHeight = Math.min(height, 400);

  const verticalLines: React.ReactNode[] = [];
  for (let x = 0; x <= snapshot.gridWidth; x++) {
    verticalLines.push(<line key={`v${x}`} x1={x * cellSize} y1={0} x2={x * cellSize} y2={height} stroke="rgba(52,67,77,0.35)" strokeWidth={0.3} />);
  }
  const horizontalLines: React.ReactNode[] = [];
  for (let y = 0; y <= snapshot.gridHeight; y++) {
    horizontalLines.push(<line key={`h${y}`} x1={0} y1={y * cellSize} x2={width} y2={y * cellSize} stroke="rgba(52,67,77,0.35)" strokeWidth={0.3} />);
  }

  return (
    <svg width={svgWidth} height={svgHeight} viewBox={`0 0 ${width} ${height}`} className="battleSnapshotSvg">
      <rect x={0} y={0} width={width} height={height} fill="#c8d6c0" />
      {verticalLines}
      {horizontalLines}
      {snapshot.boardUnits.map((unit) => (
        <rect
          key={unit.id}
          x={unit.originCellX * cellSize}
          y={unit.originCellY * cellSize}
          width={unit.sizeX * cellSize}
          height={unit.sizeY * cellSize}
          fill={unit.team === "blue" ? "#2f6f8f" : "#2e8a57"}
          opacity={0.7}
          stroke="#fff"
          strokeWidth={0.5}
        />
      ))}
    </svg>
  );
}

function formatTokenType(type: TokenType) {
  if (getInitialLanguage() === "en") {
    const labels: Record<TokenType, string> = {
      ARQUERO: "Archer",
      ESPADACHIN: "Swordsman",
    };

    return labels[type];
  }

  return type.charAt(0) + type.slice(1).toLowerCase();
}

function getTokenInitials(token: TokenData) {
  const words = token.nameToken.trim().split(/\s+/).filter(Boolean);
  const initials = words.length > 1 ? `${words[0][0]}${words[1][0]}` : token.nameToken.slice(0, 2);

  return initials.toUpperCase();
}

function getNationInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "N";

  const initials = words.length > 1 ? `${words[0][0]}${words[1][0]}` : words[0].slice(0, 2);
  return initials.toUpperCase();
}

function getTokenVisualStyle(tokenCount: number): CSSProperties {
  const columns = getTokenColumns(tokenCount);
  const rows = Math.max(1, Math.ceil(Math.max(1, tokenCount) / columns));
  const gap = 4;

  return {
    "--token-columns": columns,
    "--token-size": `min(24px, calc((100% - ${(columns - 1) * gap}px) / ${columns}), calc((100% - ${
      (rows - 1) * gap
    }px) / ${rows}))`,
  } as CSSProperties;
}

function getTokenColumns(tokenCount: number) {
  return Math.min(3, Math.max(1, tokenCount));
}

function setTransparentDragImage(event: DragEvent<HTMLElement>) {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  canvas.style.position = "fixed";
  canvas.style.left = "-9999px";
  canvas.style.top = "-9999px";
  document.body.appendChild(canvas);
  event.dataTransfer.setDragImage(canvas, 0, 0);
  requestAnimationFrame(() => canvas.remove());
}

function modeLabel(mode: Mode) {
  const labels: Record<Language, Record<Mode, string>> = {
    en: {
      select: "Select",
      height: "Edit heights",
      tokens: "Place tokens",
      units: "Place units",
      ruler: "Measure distance",
    },
    es: {
      select: "Seleccionar",
      height: "Editar alturas",
      tokens: "Colocar tokens",
      units: "Colocar unidades",
      ruler: "Medir distancia",
    },
  };

  return labels[getInitialLanguage()][mode];
}
