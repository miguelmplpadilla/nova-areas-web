import { useState } from "react";

export type Language = "en" | "es";

export const LANGUAGE_STORAGE_KEY = "nova-areas-language";

const languages: Language[] = ["en", "es"];

export function getInitialLanguage(): Language {
  if (typeof window === "undefined") return "en";

  const storedLanguage = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
  if (isLanguage(storedLanguage)) return storedLanguage;

  const deviceLanguage = window.navigator.language.toLowerCase();
  return deviceLanguage.startsWith("es") ? "es" : "en";
}

export function usePersistentLanguage() {
  const [language, setLanguageState] = useState<Language>(getInitialLanguage);

  function setLanguage(nextLanguage: Language) {
    setLanguageState(nextLanguage);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage);
    }
  }

  return [language, setLanguage] as const;
}

export function isLanguage(value: string | null): value is Language {
  return value !== null && languages.includes(value as Language);
}

export function translateLiteral(text: string, language: Language) {
  if (language === "es") return text;
  return englishLiterals[text] ?? text;
}

export function translateStatus(status: string, language: Language) {
  if (language === "es") return status;

  if (englishLiterals[status]) return englishLiterals[status];

  const teamName = "(Azul|Verde|Blue|Green)";
  const teamTranslations: Record<string, string> = {
    Azul: "Blue",
    Verde: "Green",
    Blue: "Blue",
    Green: "Green",
  };

  const victoryMatch = status.match(new RegExp(`^Victoria del bando ${teamName}$`));
  if (victoryMatch) return `${teamTranslations[victoryMatch[1]]} side wins`;

  const turnMatch = status.match(new RegExp(`^Turno del bando ${teamName}$`));
  if (turnMatch) return `${teamTranslations[turnMatch[1]]} side's turn`;

  const attackPhaseMatch = status.match(new RegExp(`^Fase de ataque del bando ${teamName}$`));
  if (attackPhaseMatch) return `${teamTranslations[attackPhaseMatch[1]]} side attack phase`;

  const targetMatch = status.match(/^Objetivo marcado para (\d+) unidades$/);
  if (targetMatch) return `Target marked for ${targetMatch[1]} units`;

  const eliminatedMatch = status.match(/^Unidad eliminada por ([\d.]+) de daño$/);
  if (eliminatedMatch) return `Unit eliminated by ${eliminatedMatch[1]} damage`;

  const combinedEliminatedMatch = status.match(/^Unidad eliminada por ([\d.]+) de daño combinado$/);
  if (combinedEliminatedMatch) return `Unit eliminated by ${combinedEliminatedMatch[1]} combined damage`;

  const damageMatch = status.match(/^([\d.]+) de daño (cercano|a distancia) aplicado$/);
  if (damageMatch) return `${damageMatch[1]} ${damageMatch[2] === "cercano" ? "melee" : "ranged"} damage applied`;

  const combinedDamageMatch = status.match(/^([\d.]+) de daño combinado aplicado por (\d+) unidades$/);
  if (combinedDamageMatch) return `${combinedDamageMatch[1]} combined damage applied by ${combinedDamageMatch[2]} units`;

  const maxBlocksMatch = status.match(/^Una unidad puede ocupar como máximo (\d+) bloques$/);
  if (maxBlocksMatch) return `A unit can occupy at most ${maxBlocksMatch[1]} blocks`;

  const assignedTeamMatch = status.match(new RegExp(`^Unidad asignada al bando ${teamName}$`));
  if (assignedTeamMatch) return `Unit assigned to ${teamTranslations[assignedTeamMatch[1]]} side`;

  const teamNationMatch = status.match(new RegExp(`^${teamName} usa la nación (.+)$`));
  if (teamNationMatch) return `${teamTranslations[teamNationMatch[1]]} uses nation ${teamNationMatch[2]}`;

  const noTeamNationMatch = status.match(new RegExp(`^${teamName} sin nación asignada$`));
  if (noTeamNationMatch) return `${teamTranslations[noTeamNationMatch[1]]} has no assigned nation`;

  const nationUpdatedMatch = status.match(/^Nación (.+) actualizada$/);
  if (nationUpdatedMatch) return `Nation ${nationUpdatedMatch[1]} updated`;

  const nationCreatedMatch = status.match(/^Nación (.+) creada$/);
  if (nationCreatedMatch) return `Nation ${nationCreatedMatch[1]} created`;

  const nationDeletedMatch = status.match(/^Nación (.+) eliminada$/);
  if (nationDeletedMatch) return `Nation ${nationDeletedMatch[1]} deleted`;

  const boardRangeMatch = status.match(/^El tablero debe medir entre (\d+) y (\d+) celdas por lado$/);
  if (boardRangeMatch) return `The board must be between ${boardRangeMatch[1]} and ${boardRangeMatch[2]} cells per side`;

  const heightMatch = status.match(/^Altura (-?\d+) aplicada con pincel (\d+x\d+)$/);
  if (heightMatch) return `Height ${heightMatch[1]} applied with ${heightMatch[2]} brush`;

  const distanceMatch = status.match(/^Distancia: (.+)$/);
  if (distanceMatch) return `Distance: ${distanceMatch[1]}`;

  return status;
}

export const appText = {
  en: {
    settings: "Settings",
    settingsTitle: "Settings",
    language: "Language",
    languageDescription: "Choose the language used by the interface.",
    english: "English",
    spanish: "Spanish",
    close: "Close",
    currentLanguage: "Current language",
    untitledBattle: "Untitled battle",
  },
  es: {
    settings: "Ajustes",
    settingsTitle: "Ajustes",
    language: "Idioma",
    languageDescription: "Elige el idioma de la interfaz.",
    english: "Inglés",
    spanish: "Español",
    close: "Cerrar",
    currentLanguage: "Idioma actual",
    untitledBattle: "Batalla sin nombre",
  },
} satisfies Record<Language, Record<string, string>>;

const englishLiterals: Record<string, string> = {
  "Menu de inicio": "Start menu",
  "Iniciar batalla": "Start battle",
  "Cargar batalla": "Load battle",
  "Creador de skins": "Skin creator",
  "Maniqui base": "Base mannequin",
  Cabeza: "Head",
  Cuello: "Neck",
  Torso: "Torso",
  Brazos: "Arms",
  Piernas: "Legs",
  Pies: "Feet",
  Armas: "Weapons",
  Escudos: "Shields",
  "Eliminar accesorio": "Delete accessory",
  "Eliminar variante": "Delete variant",
  "¿Eliminar esta variante?": "Delete this variant?",
  "¿Eliminar este accesorio?": "Delete this accessory?",
  "¿Eliminar el original? Pasara a ser el original la variante": "Delete the original? The variant that will become the original is",
  "No se pudo eliminar la variante.": "Could not delete the variant.",
  "No se pudo eliminar el accesorio.": "Could not delete the accessory.",
  "Eliminando...": "Deleting...",
  "Daño que suma": "Damage added",
  "Alcance que suma": "Range added",
  "Arma a distancia (tiene alcance)": "Ranged weapon (has range)",
  "A distancia": "Ranged",
  "Cuerpo a cuerpo": "Melee",
  alcance: "range",
  "Con la skin, el token tendra": "With the skin, the token will have",
  "Objeto eliminado: solo existe en esta skin": "Deleted item: it only exists in this skin",
  "Selecciona una parte del cuerpo.": "Select a body part.",
  "Añadir accesorio": "Add accessory",
  "Nuevo accesorio": "New accessory",
  "Armadura que da": "Armor granted",
  "Armadura que quita": "Armor removed",
  "Velocidad que da": "Speed granted",
  "Velocidad que quita": "Speed removed",
  armadura: "armor",
  velocidad: "speed",
  daño: "damage",
  "Sin modificadores": "No modifiers",
  "Guardar accesorio": "Save accessory",
  "El accesorio necesita un nombre.": "The accessory needs a name.",
  "Original": "Original",
  "Suma": "Adds",
  "Resta": "Subtracts",
  "respecto al original": "compared to the original",
  "Editar variante": "Edit variant",
  "Añadir variante": "Add variant",
  "Nueva variante": "New variant",
  "Guardar variante": "Save variant",
  "Elegir variante": "Choose variant",
  "Puesto": "Equipped",
  "variante": "variant",
  "variantes": "variants",
  "Estos valores se suman o restan a los del original": "These values are added to or subtracted from the original",
  "La variante necesita un nombre.": "The variant needs a name.",
  "Necesita al menos una imagen (delantera o trasera).": "It needs at least one image (front or back).",
  "No se pudo guardar la variante.": "Could not save the variant.",
  "Imagen delantera": "Front image",
  "Imagen trasera": "Back image",
  "Se dibuja delante del maniqui": "Drawn in front of the mannequin",
  "Se dibuja detras del maniqui": "Drawn behind the mannequin",
  "Sin imagen": "No image",
  'Todavia no hay accesorios. Pulsa "Añadir accesorio" para crear uno.': 'No accessories yet. Click "Add accessory" to create one.',
  "Guardar cambios": "Save changes",
  "Editar accesorio": "Edit accessory",
  "Posicion y tamaño": "Position and size",
  "Arrastra el accesorio sobre el maniqui para moverlo y tira de las esquinas para cambiar su tamaño.": "Drag the accessory over the mannequin to move it and pull the corners to resize it.",
  "Arrastra el accesorio para moverlo, tira de las esquinas para cambiar su tamaño y usa el asa circular para rotarlo.": "Drag the accessory to move it, pull the corners to resize it, and use the circular handle to rotate it.",
  Tamaño: "Size",
  Rotacion: "Rotation",
  "Orden de capas": "Layer order",
  "Centrado": "Centered",
  "Desplazado": "Moved",
  "Ajustar en el maniqui": "Adjust on the mannequin",
  "Sube primero una imagen.": "Upload an image first.",
  "Restablecer": "Reset",
  "Aplicar": "Apply",
  "Poner en el maniqui": "Put on the mannequin",
  "Quitar del maniqui": "Remove from the mannequin",
  "No se pudo guardar el accesorio.": "Could not save the accessory.",
  "Paso que fallo": "Failed step",
  Codigo: "Code",
  Detalle: "Detail",
  "Configuracion de Firebase": "Firebase configuration",
  "Compresion de la imagen": "Image compression",
  "Subida de la imagen a Firebase Storage": "Image upload to Firebase Storage",
  "Guardado de los datos en Firestore": "Saving data to Firestore",
  "No tienes permiso para subir a Storage. Revisa las reglas de Firebase Storage.": "You don't have permission to upload to Storage. Check the Firebase Storage rules.",
  "No has iniciado sesion o la sesion ha caducado.": "You are not signed in or your session expired.",
  "El bucket de Storage no existe. Revisa VITE_FIREBASE_STORAGE_BUCKET.": "The Storage bucket does not exist. Check VITE_FIREBASE_STORAGE_BUCKET.",
  "El proyecto de Firebase no existe o no tiene Storage activado.": "The Firebase project does not exist or Storage is not enabled.",
  "Se ha superado la cuota de Firebase Storage.": "Firebase Storage quota exceeded.",
  "La subida tardo demasiado. Revisa tu conexion.": "The upload took too long. Check your connection.",
  "La subida fue cancelada.": "The upload was cancelled.",
  "Error desconocido de Storage. Suele indicar que Storage no esta activado en el proyecto o un problema de CORS.": "Unknown Storage error. Usually means Storage is not enabled for the project or a CORS problem.",
  "No tienes permiso para escribir en Firestore. Revisa las reglas de Firestore.": "You don't have permission to write to Firestore. Check the Firestore rules.",
  "Firestore no esta disponible. Revisa tu conexion.": "Firestore is unavailable. Check your connection.",
  "Se ha superado la cuota de Firestore.": "Firestore quota exceeded.",
  "Firestore rechazo los datos enviados.": "Firestore rejected the submitted data.",
  "La base de datos de Firestore no existe en el proyecto.": "The Firestore database does not exist in the project.",
  "Lista de tokens": "Token list",
  "Lista de unidades": "Unit list",
  "Lista de naciones": "Nation list",
  Naciones: "Nations",
  "Cerrar sesion": "Sign out",
  "Crear token": "Create token",
  "No hay tokens creados.": "No tokens created.",
  "Editar plantilla": "Edit template",
  "Guarda una unidad desde el modal de una unidad colocada.": "Save a unit from the modal of a placed unit.",
  Unidad: "Unit",
  Info: "Info",
  "Crear nación": "Create nation",
  "No hay naciones creadas.": "No nations created.",
  Editar: "Edit",
  Eliminar: "Delete",
  "Prototipo web del tablero táctico": "Tactical board web prototype",
  Turno: "Turn",
  "Sin nación": "No nation",
  "Fase:": "Phase:",
  movimiento: "movement",
  ataque: "attack",
  Unidades: "Units",
  Tokens: "Tokens",
  "Finalizar movimiento": "Finish movement",
  "Finalizar ataque": "Finish attack",
  Rendirse: "Surrender",
  Tablero: "Board",
  Capa: "Layer",
  Herramientas: "Tools",
  Herramienta: "Tool",
  Seleccionar: "Select",
  Alturas: "Heights",
  Regla: "Ruler",
  Equipo: "Team",
  Nación: "Nation",
  "Época": "Era",
  "Sin época": "No era",
  "Épocas": "Eras",
  "Añadir época": "Add era",
  "Año": "Year",
  "Bandera": "Flag",
  Ancho: "Width",
  Alto: "Height",
  "Aplicar tamaño": "Apply size",
  Fondo: "Background",
  "Quitar fondo": "Remove background",
  "Nombre de la batalla": "Battle name",
  "arrastra": "drag",
  "arrastra una unidad guardada": "drag a saved unit",
  "arrastra para mover": "drag to move",
  "Batalla en curso": "Battle in progress",
  "Comenzar batalla": "Start battle",
  "Guardando...": "Saving...",
  "Guardar batalla": "Save battle",
  Altura: "Height",
  Pincel: "Brush",
  Centrar: "Center",
  "Cambiar tamaño": "Resize",
  "Unidad seleccionada": "Selected unit",
  "Selecciona una unidad del tablero para ver sus datos.": "Select a unit on the board to see its data.",
  "Iniciar movimiento": "Start movement",
  Cancelar: "Cancel",
  "Click izquierdo para puntos. Click derecho para confirmar.": "Left click for points. Right click to confirm.",
  "Marca una unidad enemiga en alcance y pulsa Finalizar ataque en la barra superior.":
    "Mark an enemy unit in range and press Finish attack in the top bar.",
  Vida: "Life",
  Armadura: "Armor",
  Velocidad: "Speed",
  Daño: "Damage",
  "Alcance total": "Total range",
  "Daño larga": "Ranged damage",
  "Daño cercana": "Melee damage",
  "Alcance largo": "Ranged range",
  "Alcance cercano": "Melee range",
  Biblioteca: "Library",
  Lista: "List",
  "Arrastra un token al tablero o encima de una unidad.": "Drag a token onto the board or onto a unit.",
  "Arrastra una unidad guardada al tablero. Info solo edita la unidad guardada.":
    "Drag a saved unit onto the board. Info only edits the saved unit.",
  "Cargando batallas...": "Loading battles...",
  "No hay batallas guardadas.": "No saved battles.",
  "Sin fecha": "No date",
  Actualizar: "Refresh",
  "Datos locales sin guardar": "Unsaved local data",
  "Hay tokens, unidades o naciones de este dispositivo que no estan en la nube. Puedes guardarlos ahora o continuar usando solo la biblioteca remota.":
    "There are tokens, units, or nations on this device that are not in the cloud. You can save them now or continue using only the remote library.",
  "No hay tokens locales pendientes.": "No pending local tokens.",
  "No hay unidades locales pendientes.": "No pending local units.",
  "No hay naciones locales pendientes.": "No pending local nations.",
  "Con icono": "With icon",
  "Sin icono": "No icon",
  "Guardar en la nube": "Save to cloud",
  "Usar solo la nube": "Use cloud only",
  "Si inicias la batalla, no podrás volver a modificar el tamaño del grid ni el fondo. Tampoco podrás cambiar el tamaño de las unidades ni modificar su posición arrastrándolas.":
    "Once you start the battle, you will not be able to change the grid size or background. You also will not be able to resize units or move them by dragging.",
  Victoria: "Victory",
  "Volver al menu de inicio": "Back to start menu",
  "Cambiar tamaño del tablero": "Resize board",
  "Al cambiar el tamaño del grid, las alturas fuera del nuevo límite y las unidades que no quepan en el mapa pueden eliminarse.":
    "When the grid size changes, heights outside the new limit and units that no longer fit on the map may be removed.",
  "Tamaño actual:": "Current size:",
  "Nuevo tamaño:": "New size:",
  Limpiar: "Clear",
  Aleatorio: "Random",
  "Editar nación": "Edit nation",
  Nombre: "Name",
  Icono: "Icon",
  "Icono seleccionado": "Icon selected",
  Quitar: "Remove",
  Guardar: "Save",
  "Unidad guardada": "Saved unit",
  "Los cambios aquí solo modifican esta unidad de la lista.": "Changes here only modify this unit in the list.",
  Filtro: "Filter",
  Todos: "All",
  Bando: "Side",
  "Bando de la unidad": "Unit side",
  "Guardar copia": "Save copy",
  "Editar token guardado": "Edit saved token",
  "Editar token colocado": "Edit placed token",
  "Los tokens colocados que no hayan sido editados dentro de una unidad se actualizarán con esta plantilla.":
    "Placed tokens that have not been edited inside a unit will be updated with this template.",
  "Estos cambios afectan solo a este token dentro de la unidad guardada.":
    "These changes affect only this token inside the saved unit.",
  "Estos cambios afectan solo a este token colocado.": "These changes affect only this placed token.",
  Listo: "Ready",
  "Cargando biblioteca...": "Loading library...",
  "Biblioteca sincronizada": "Library synced",
  "Hay datos locales sin guardar en la nube": "There is local data not saved to the cloud",
  "No se pudo sincronizar la biblioteca": "The library could not be synced",
  "Firebase no esta configurado todavia": "Firebase is not configured yet",
  "No se pudo cerrar sesion": "Could not sign out",
  "Batalla iniciada": "Battle started",
  "Nueva batalla preparada": "New battle ready",
  "Escena reiniciada": "Scene reset",
  "Guardando batalla...": "Saving battle...",
  "Batalla guardada": "Battle saved",
  "No se pudo guardar la batalla": "Battle could not be saved",
  "Batallas cargadas": "Battles loaded",
  "No se pudieron cargar las batallas": "Battles could not be loaded",
  "Cargando batalla...": "Loading battle...",
  "No se encontro la batalla": "Battle was not found",
  "Batalla cargada": "Battle loaded",
  "No se pudo cargar la batalla": "Battle could not be loaded",
  "Arrastra el token hasta una casilla o unidad": "Drag the token to a cell or unit",
  "Arrastra la unidad guardada hasta el tablero": "Drag the saved unit to the board",
  "Arrastra la unidad hasta su nueva casilla": "Drag the unit to its new cell",
  "Regla reiniciada": "Ruler reset",
  "Mapa centrado": "Map centered",
  "Punto inicial de la regla marcado": "Ruler start point marked",
  "No puedes interactuar con el bando que no tiene el turno": "You cannot interact with the side that does not have the turn",
  "Celda vacía": "Empty cell",
  "Esa unidad ya ha atacado en este turno": "That unit has already attacked this turn",
  "Unidad lista para atacar": "Unit ready to attack",
  "Época asignada al equipo": "Era assigned to team",
  "Añade al menos una época a la nación": "Add at least one era to the nation",
  "Selecciona una unidad antes de marcar objetivo": "Select a unit before marking a target",
  "Ataque preparado para esta unidad": "Attack prepared for this unit",
  "Esa unidad ya ha movido en este turno": "That unit has already moved this turn",
  "Ninguna unidad disponible tiene ese objetivo a alcance": "No available unit has that target in range",
  "Selecciona un objetivo antes de atacar": "Select a target before attacking",
  "Solo puede mover el bando activo": "Only the active side can move",
  "Marca la ruta con click izquierdo. Click derecho para confirmar.":
    "Mark the route with left click. Right click to confirm.",
  "El objetivo debe ser del bando contrario": "The target must be on the opposing side",
  "Objetivo fuera de la capa de ataque": "Target outside the attack layer",
  "Objetivo fuera de alcance": "Target out of range",
  "El ataque no ha acertado": "The attack missed",
  "Sin daño cercano disponible": "No melee damage available",
  "Sin daño a distancia disponible": "No ranged damage available",
  "Ruta bloqueada: esa posicion no es valida para la unidad": "Route blocked: that position is not valid for the unit",
  "Punto de movimiento anadido": "Movement point added",
  "Marca al menos un punto de movimiento antes de confirmar": "Mark at least one movement point before confirming",
  "No se puede confirmar una ruta bloqueada": "A blocked route cannot be confirmed",
  "La posicion final ya no es valida": "The final position is no longer valid",
  "Ruta de movimiento preparada": "Movement route ready",
  "Ejecutando movimientos": "Executing movements",
  "No se puede crear una unidad en esa celda": "A unit cannot be created in that cell",
  "Token colocado como nueva unidad": "Token placed as a new unit",
  "Token añadido a la unidad": "Token added to the unit",
  "La unidad está llena": "The unit is full",
  "No se puede colocar esa unidad ahí": "That unit cannot be placed there",
  "Unidad colocada": "Unit placed",
  "La unidad no cabe en esa posición": "The unit does not fit in that position",
  "Unidad movida": "Unit moved",
  "Reducción bloqueada: borra tokens antes de usar ese tamaño": "Reduction blocked: delete tokens before using that size",
  "La unidad no cabe con ese tamaño": "The unit does not fit at that size",
  "Tamaño actualizado": "Size updated",
  "Unidad guardada como copia": "Unit saved as copy",
  "Unidad eliminada del tablero": "Unit removed from the board",
  "Revisa los datos del token": "Check the token data",
  "Token creado": "Token created",
  "Introduce el nombre de la nación": "Enter the nation name",
  "Ya existe una nación con ese nombre": "A nation with that name already exists",
  "Nación eliminada": "Nation deleted",
  "Plantilla actualizada": "Template updated",
  "Token de unidad colocada actualizado": "Placed unit token updated",
  "Token de unidad guardada actualizado": "Saved unit token updated",
  "El tablero ya tiene ese tamaño": "The board already has that size",
  "Tamaño del tablero actualizado": "Board size updated",
  "Guardando datos locales en la nube...": "Saving local data to the cloud...",
  "Datos locales guardados en la nube": "Local data saved to the cloud",
  "No se pudieron guardar los datos locales en la nube": "Local data could not be saved to the cloud",
  "Usando la biblioteca guardada en la nube": "Using the library saved in the cloud",
  "Idioma cambiado a español": "Language changed to Spanish",
  "Language changed to English": "Language changed to English",
  "Vida base": "Base life",
  "Vida actual": "Current life",
  "Armadura base": "Base armor",
  "Armadura actual": "Current armor",
  "Durabilidad armadura": "Armor durability",

  Alcance: "Range",
  Puntería: "Accuracy",
  Tipo: "Type",
  "Comprobando sesion...": "Checking session...",
  "Inicia sesion para continuar.": "Sign in to continue.",
  "Falta configurar Firebase. Anade las variables VITE_FIREBASE_API_KEY y VITE_FIREBASE_APP_ID del proyecto nova-areas.":
    "Firebase is not configured. Add the VITE_FIREBASE_API_KEY and VITE_FIREBASE_APP_ID variables for the nova-areas project.",
  "Iniciar sesion": "Sign in",
  Registrarse: "Register",
  "Continuar con Google": "Continue with Google",
  "Nombre completo": "Full name",
  "Nombre y apellidos": "Full name",
  Email: "Email",
  Contrasena: "Password",
  "Mínimo 6 caracteres": "Minimum 6 characters",
  "Crear cuenta": "Create account",
  "Firebase no esta configurado todavia.": "Firebase is not configured yet.",
  "Introduce tu nombre completo para registrarte.": "Enter your full name to register.",
  "Introduce un email valido y una contrasena de al menos 6 caracteres.":
    "Enter a valid email and a password with at least 6 characters.",
  "Ya existe una cuenta con ese email.": "An account with that email already exists.",
  "El email no es valido.": "The email is not valid.",
  "Email o contrasena incorrectos.": "Incorrect email or password.",
  "Se ha cerrado la ventana de Google antes de completar el acceso.":
    "The Google window was closed before completing sign-in.",
  "La contrasena debe tener al menos 6 caracteres.": "The password must have at least 6 characters.",
  "No se ha podido completar el acceso.": "Access could not be completed.",
  "Usar dados": "Use dice",
  "Cantidad de dados": "Number of dice",
  "Caras por dado": "Faces per die",
  "Log de batalla": "Battle log",
  "Ver escenario": "View scenario",
  "Ocultar escenario": "Hide scenario",
  "Exportar a PDF": "Export to PDF",
  "No hay entradas en el log.": "No entries in the log.",
  "Batalla iniciada por": "Battle started by",
  "Posición inicial": "Initial position",
  "Posición inicial de las unidades": "Initial unit positions",
  "Inicio de turno": "Turn start",
  "Skin": "Skin",
  "Sin skin": "No skin",
  "Elegir skin": "Choose skin",
  "Guardar skin": "Save skin",
  "Skins guardadas": "Saved skins",
  "No hay skins guardadas.": "No saved skins.",
  "No hay skins guardadas. Crea una en el creador de skins.": "No saved skins. Create one in the skin creator.",
  "La skin necesita un nombre.": "The skin needs a name.",
  "Equipa al menos un accesorio.": "Equip at least one accessory.",
  "No se pudo guardar la skin.": "Could not save the skin.",
  "Sobrescribir": "Overwrite",
  "Sobrescribir skin": "Overwrite skin",
  "accesorio": "accessory",
  "accesorios": "accessories",
  "Movimiento": "Movement",
  "Ataque": "Attack",
  "Rendición": "Surrender",
  "unidades movidas": "units moved",
  "sin movimientos": "no movements",
};
