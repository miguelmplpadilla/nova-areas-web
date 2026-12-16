# Nova Areas

Aplicación web de **wargame táctico por turnos** sobre un tablero de casillas. Permite diseñar escenarios (alturas del terreno, fondo, capas), crear tropas (*tokens*), agruparlas en unidades, darles una apariencia con el **creador de skins** y jugar batallas entre dos bandos con niebla de guerra, moral, estamina, munición y un registro de batalla exportable.

Cada usuario tiene su propia biblioteca (tokens, unidades, naciones, skins) y sus batallas guardadas en la nube con Firebase.

## Capturas

### Batalla
Tablero con el mapa de fondo, niebla de guerra (solo se ve el entorno de las unidades del bando activo), panel de turno y acciones de la fase de movimiento.

![Batalla en curso](docs/screenshots/Battle.png)

### Creador de skins
Partes del cuerpo a la izquierda, maniquí en el centro donde se colocan los accesorios y skins guardadas con sus modificadores de estadísticas.

![Creador de skins](docs/screenshots/SkinCreator.png)

### Menú de inicio y biblioteca de tokens
Desde el menú se inicia o carga una batalla y se gestionan tokens, unidades y naciones.

![Menú de inicio](docs/screenshots/MainMenu.png)

### Inicio de sesión
Acceso con email/contraseña o con Google (Firebase Auth).

![Pantalla de inicio de sesión](docs/screenshots/login.png)

---

## Índice

- [Capturas](#capturas)
- [Stack tecnológico](#stack-tecnológico)
- [Puesta en marcha](#puesta-en-marcha)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Arquitectura](#arquitectura)
- [Módulos en detalle](#módulos-en-detalle)
- [Reglas del juego](#reglas-del-juego)
- [Persistencia de datos](#persistencia-de-datos)
- [Internacionalización](#internacionalización)
- [Despliegue](#despliegue)
- [Créditos](#créditos)

---

## Stack tecnológico

| Tecnología | Uso |
|---|---|
| **React 19** | Interfaz (componentes funcionales + hooks) |
| **TypeScript 5** | Tipado estático de todo el dominio del juego |
| **Vite 7** | Servidor de desarrollo y build |
| **Firebase Auth** | Login con email/contraseña y con Google |
| **Cloud Firestore** | Biblioteca del usuario, batallas, skins y accesorios |
| **Firebase Storage** | Imágenes (banderas, iconos de nación, fondos, accesorios de skins) |
| **Firebase Hosting** | Publicación de la web (SPA) |

No se usa ninguna librería de estado ni de UI externa: todo el estado vive en React y los estilos están en CSS plano (`src/styles.css`).

---

## Puesta en marcha

### Requisitos

- Node.js 20 o superior
- Un proyecto de Firebase con Authentication (Email/Password y Google), Firestore y Storage activados

### Instalación

```bash
npm install
cp .env.example .env   # y rellena los valores de tu proyecto de Firebase
npm run dev            # http://127.0.0.1:5173
```

### Variables de entorno

Se leen en `src/firebase.ts` mediante `import.meta.env`. Ver `.env.example`:

| Variable | Descripción |
|---|---|
| `VITE_FIREBASE_API_KEY` | API key web del proyecto |
| `VITE_FIREBASE_AUTH_DOMAIN` | Dominio de autenticación |
| `VITE_FIREBASE_PROJECT_ID` | ID del proyecto |
| `VITE_FIREBASE_STORAGE_BUCKET` | Bucket de Storage |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Sender ID |
| `VITE_FIREBASE_APP_ID` | App ID |

Si faltan `VITE_FIREBASE_API_KEY` o `VITE_FIREBASE_APP_ID`, la app arranca igualmente pero muestra un aviso en la pantalla de login y no inicializa Firebase (`isFirebaseConfigured = false`).

> El archivo `.env` está en `.gitignore` y **nunca debe subirse al repositorio**.

### Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo de Vite en `127.0.0.1` |
| `npm run build` | Comprobación de tipos (`tsc -b`) y build de producción en `dist/` |
| `npm run preview` | Sirve localmente el build de `dist/` |

---

## Estructura del proyecto

```
nova-areas-web/
├── index.html                  # HTML raíz; monta <div id="root">
├── vite.config.ts              # Configuración de Vite (plugin de React)
├── firebase.json / .firebaserc # Configuración de Firebase Hosting
├── tsconfig*.json              # Configuración de TypeScript (app + node)
├── .env.example                # Plantilla de variables de entorno
└── src/
    ├── main.tsx                         # Punto de entrada: AuthGate -> App
    ├── firebase.ts                      # Inicialización de Firebase (auth, db, storage)
    ├── AuthGate.tsx                     # Pantalla de login/registro y control de sesión
    ├── App.tsx                          # Componente principal: tablero, paneles y motor de batalla
    ├── gameLogic.ts                     # Lógica pura: grid, tokens, unidades, dados, skins
    ├── types.ts                         # Tipos del dominio (Token, Unit, Grid, Nation…)
    ├── storage.ts                       # Persistencia: localStorage + Firestore + Storage
    ├── i18n.ts                          # Idioma (es/en) y traducciones
    ├── SkinCreator.tsx                  # Editor de skins por partes del cuerpo
    ├── SkinPreview.tsx                  # Render de una skin sobre el maniquí + suma de stats
    ├── SkinAccessoryPlacement.tsx       # Editor visual de posición/escala/rotación de accesorios
    ├── SkinAccessoryVariantPicker.tsx   # Selector de variantes de un accesorio
    ├── styles.css                       # Estilos de toda la aplicación
    └── Images/                          # Fondo por defecto, maniquí e iconos de partes
```

---

## Arquitectura

```
main.tsx
  └── <AuthGate>                ← escucha onAuthStateChanged; si no hay usuario, muestra login
        └── <App user={user}>   ← pantallas: "home" | "game" | "skins"
              ├── Tablero (grid + unidades + niebla + regla + rutas + efectos)
              ├── Panel derecho: "tokens" | "units" | "nations"
              └── <SkinCreator> (pantalla "skins")
                     ├── <SkinPreview>
                     ├── <AccessoryPlacementModal>
                     └── <SkinAccessoryVariantPicker>

gameLogic.ts  ← funciones puras sin dependencias de React ni Firebase
storage.ts    ← único módulo que habla con localStorage / Firestore / Storage
firebase.ts   ← único módulo que inicializa el SDK
```

Principios de diseño:

- **Lógica separada de la vista**: cálculos de tokens, unidades, colocación, dados y aplicación de skins viven en `gameLogic.ts` como funciones puras.
- **Una única capa de persistencia** (`storage.ts`): la UI no llama directamente a Firestore ni a Storage.
- **Datos normalizados al cargar**: todas las lecturas pasan por funciones `normalize*` que rellenan campos que falten, de forma que datos guardados con versiones antiguas siguen funcionando.
- **Estado inmutable**: las actualizaciones crean objetos nuevos (`{ ...unit, ... }`), lo que permite guardar *snapshots* del tablero en el log de batalla.

---

## Módulos en detalle

### `src/main.tsx`
Renderiza `<AuthGate>` en modo `StrictMode` y, cuando hay un usuario autenticado, le pasa ese `user` a `<App>`.

### `src/firebase.ts`
Construye la configuración a partir de las variables `VITE_FIREBASE_*`, y solo si están presentes inicializa la app y exporta `auth`, `db` (Firestore), `cloudStorage` y `googleProvider`. La sesión se persiste en `localStorage` (`browserLocalPersistence`).

### `src/AuthGate.tsx`
Componente "puerta" con *render prop* (`children: (user) => ReactNode`):
- Mientras comprueba la sesión muestra "Comprobando sesión…".
- Ofrece **inicio de sesión** y **registro** con email/contraseña (con nombre completo, guardado en `displayName`) y **acceso con Google** mediante popup.
- Valida la entrada (nombre ≥ 3 caracteres, contraseña ≥ 6) y traduce los códigos de error de Firebase (`auth/invalid-credential`, `auth/email-already-in-use`…) a mensajes legibles.

### `src/types.ts`
Modelo de dominio:

| Tipo | Descripción |
|---|---|
| `TokenData` | Un soldado: vida, armadura y durabilidad, daño fijo o con dados (`XdY`), velocidad, alcance (`aim`), precisión (`accuracy`), tipo (`ARQUERO` / `ESPADACHIN`), nación/época y skin. `skinModifiers` guarda lo que la skin sumó/restó. |
| `SavedUnitData` | Plantilla de unidad: tamaño en bloques (`sizeX × sizeY`) y sus tokens. |
| `UnitData` | Unidad colocada en el tablero: bando, capa, posición, moral, estamina y munición. |
| `GridState` | Ancho, alto y matriz de celdas con `height`. |
| `NationData` / `NationEraData` | Naciones con icono y épocas (año + bandera). |
| `SkinStatTotals` | Totales de una skin (armadura ±, velocidad ±, daño, alcance). |
| `TokenFormData` | Estado del formulario de tokens (todo en `string`). |

### `src/gameLogic.ts`
Funciones puras del juego:

- **Grid**: `createGrid` (30×45 por defecto) y `resizeGrid` (conserva las celdas existentes).
- **Tokens**: `createTokenFromForm` valida y crea un token; `tokenToForm` hace el camino inverso **quitando los modificadores de la skin** para que al volver a guardar no se apliquen dos veces; `applyFormToToken` edita uno existente.
- **Skins**: `applySkinToBaseStats` aplica los totales de la skin sobre los valores base (nunca por debajo de 0, alcance máximo 100) y devuelve los modificadores reales aplicados. Con dados, el daño de la skin se suma a cada tirada (`getTokenDiceBonus`).
- **Unidades**: `maxTokensForUnit` (2 tokens por bloque), `getUnitCells`, `findUnitAt`, `canPlaceUnit` (dentro del grid, máx. 4 bloques, terreno de altura ≤ 1 y sin solapar en la misma capa), `createUnitFromToken`, `cloneUnitForBoard`.
- **Combate**: `rollDice`, `getTokenDamageValue` (valor medio esperado con dados), `summarizeTokens` (totales de vida, armadura, daño y alcance, separando cuerpo a cuerpo y distancia), `getBaseAmmoForTokens` (5 de munición por arquero).
- **Formato**: `formatWithSkin` muestra valores como `20+9` para distinguir lo base de lo aportado por la skin.

### `src/App.tsx`
Componente principal y motor de la batalla. Contiene:

- **Pantallas**: menú de inicio (nueva batalla, cargar batalla, skins), juego y creador de skins.
- **Modos de edición** (`Mode`): `select`, `height` (pincel de alturas de -1 a 9 con tamaño de pincel hasta 9), `tokens`, `units` y `ruler` (regla en metros, 1 celda = 1 m).
- **Tablero**: zoom con rueda, desplazamiento arrastrando, centrado automático, imagen de fondo (por defecto, personalizada o ninguna), hasta 10 capas y **renderizado virtualizado** (solo se pintan las celdas visibles más un margen de *overscan*) para soportar grids de hasta 100×100.
- **Drag & drop**: arrastrar tokens y unidades guardadas desde el panel derecho al tablero, añadir tokens a una unidad existente, mover y redimensionar unidades.
- **Paneles**: biblioteca de tokens (crear, editar, aleatorio, filtrar por tipo), unidades guardadas y naciones (con épocas, banderas e iconos).
- **Batalla**: fases, turnos, rutas de movimiento con waypoints, selección de objetivos, ataques en grupo, efectos de partículas animados, animación de movimiento celda a celda, moral, estamina, munición, rendición y victoria.
- **Log de batalla**: cada acción se registra con un *snapshot* del tablero y puede exportarse a **PDF** (abre una ventana de impresión).
- **Guardar/cargar** batallas en la nube y sincronizar la biblioteca del usuario.

### `src/storage.ts`
Capa de persistencia (ver [Persistencia de datos](#persistencia-de-datos)). Incluye además la gestión de errores por etapas al guardar accesorios (`SkinAccessorySaveError` con `stage: "config" | "compress" | "upload" | "firestore"`), la compresión de imágenes a WebP antes de subirlas y la limpieza de imágenes huérfanas en Storage cuando se borra o se sustituye algo.

### Creador de skins
- **`SkinCreator.tsx`**: pantalla con panel izquierdo de **partes del cuerpo** (cabeza, cuello, torso, brazos, piernas, pies, arma, escudo) y panel derecho con los **accesorios** de esa parte. Cada accesorio tiene imagen frontal y trasera, estadísticas (bonus/penalización de armadura y velocidad, daño, alcance si es arma a distancia) y **variantes**. Las skins guardadas son combinaciones de accesorios; si se borra un accesorio usado por una skin, su apariencia se "desacopla" para que la skin no se rompa.
- **`SkinPreview.tsx`**: dibuja las capas (`back` / `front`) de cada accesorio sobre el maniquí y suma sus estadísticas (`sumSkinStats`, `getLiveSkinStats`).
- **`SkinAccessoryPlacement.tsx`**: editor interactivo para colocar un accesorio sobre el maniquí (arrastrar, escalar desde las esquinas entre 0.1× y 3×, rotar). Detecta el área visible de la imagen ignorando la transparencia.
- **`SkinAccessoryVariantPicker.tsx`**: rejilla de variantes con *tooltip* que muestra qué cambia cada una respecto a la base.

Al asignar una skin a un token, sus estadísticas se suman automáticamente a las del token (ver `applySkinToBaseStats`).

---

## Reglas del juego

Las constantes están al principio de `src/App.tsx` y `src/gameLogic.ts`.

### Tropas y unidades
- Dos tipos de token: **Arquero** (a distancia) y **Espadachín** (cuerpo a cuerpo).
- Una unidad ocupa de 1 a **4 bloques** y admite **2 tokens por bloque**.
- Las unidades solo pueden estar en celdas con altura ≤ 1.

### Movimiento
- Las rutas se trazan por segmentos rectos (horizontales o verticales) mediante waypoints.
- Cada celda recorrida cuesta **0,5 de estamina**.

### Visión y niebla de guerra
- Cada unidad ve en un radio de **3 celdas**.
- Las celdas con altura > 3 bloquean la línea de visión.
- Las zonas ya descubiertas se recuerdan por bando.

### Ataque
- Si el objetivo está a distancia de cuerpo a cuerpo se usa el daño melee; si no, el de distancia (si hay munición).
- Cada token tira según su **precisión** (`accuracy`, 0–100 %) y aplica su daño fijo o su tirada de dados.
- Varias unidades pueden atacar al mismo objetivo en el mismo turno.
- **Armadura**: reduce el daño en proporción `armadura total / vida base` (máx. 90 %) y pierde 1 de durabilidad por impacto; con durabilidad 0 la armadura desaparece.
- El daño se reparte entre los tokens vivos en orden.

### Munición
- 5 disparos por arquero. Sin munición, los arqueros combaten cuerpo a cuerpo con alcance 1 y la **mitad de daño**.

### Estamina
- 10 por unidad. Atacar cuesta 1; moverse, 0,5 por celda.
- Las unidades que ni se mueven ni atacan recuperan 1 por turno.
- Con estamina ≤ 75 %, precisión y daño se multiplican por **0,75**.

### Moral
- Empieza en 100.
- Penalizaciones por unidad al perder el 25 % / 50 % / 75 % de los tokens: −10 / −20 / −70.
- Penalizaciones a todo el bando al perder el 25 % / 50 % de sus tokens: −20 / −40.
- Bonus de +50 por superioridad numérica y +30 por destruir una unidad enemiga.
- Una unidad con la moral rota **huye**.

### Victoria
Gana el bando que elimina a todas las unidades enemigas o aquel cuyo rival se rinde.

---

## Persistencia de datos

### Firestore

```
users/{uid}/
├── libraries/default          # tokens, unidades guardadas y naciones
├── battles/{battleId}         # estado completo de una batalla (ordenadas por updatedAt)
├── skinAccessories/{id}       # accesorios del creador de skins (+ variantes)
└── savedSkins/{id}            # skins guardadas (combinaciones de accesorios)
```

### Firebase Storage

```
users/{uid}/library/nations/{nationId}.webp
users/{uid}/library/nations/{nationId}/eras/{eraId}.webp
users/{uid}/skins/accessories/{accessoryId}/...
users/{uid}/skins/accessories/{accessoryId}/variants/{variantId}/...
```

En Firestore solo se guarda la **ruta** de cada imagen; al cargar se resuelve su URL de descarga.

### localStorage
Se usa como caché local con claves por usuario (`NovaAreas.TokensList`, `NovaAreas.UnitsList`, `NovaAreas.NationsList`, `NovaAreas.TeamNations`). Al iniciar sesión, la biblioteca de la nube y la local se **fusionan por `id`** (`mergeLibraries`). El idioma se guarda en `nova-areas-language`.

### Reglas de seguridad recomendadas
Como cada usuario solo debe acceder a sus propios datos, las reglas de Firestore y Storage deberían limitarse a `users/{uid}/**` con `request.auth.uid == uid`.

---

## Internacionalización

`src/i18n.ts` soporta **español** e **inglés**:
- El idioma inicial se toma de `localStorage` o, si no hay, del idioma del navegador.
- Los textos de la interfaz están escritos en español y `translateLiteral` los traduce a inglés mediante un diccionario.
- `translateStatus` traduce mensajes dinámicos (turno, victoria, objetivos…) con expresiones regulares.

---

## Despliegue

El proyecto se publica en **Firebase Hosting** como SPA (todas las rutas reescriben a `/index.html`):

```bash
npm run build
firebase deploy --only hosting
```

`dist/` es un artefacto de build y no se versiona.

---

## Créditos

Los iconos de las partes del cuerpo del creador de skins provienen de [game-icons.net](https://game-icons.net) (licencia CC BY 3.0). Detalle de autores en `src/Images/skins/icons/CREDITS.md`.
