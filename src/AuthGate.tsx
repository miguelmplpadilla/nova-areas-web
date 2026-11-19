import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User,
} from "firebase/auth";
import { auth, googleProvider, isFirebaseConfigured } from "./firebase";
import { translateLiteral, usePersistentLanguage, type Language } from "./i18n";

type AuthMode = "login" | "register";

type AuthGateProps = {
  children: (user: User) => ReactNode;
};

export default function AuthGate({ children }: AuthGateProps) {
  const [language] = usePersistentLanguage();
  const l = (value: string) => translateLiteral(value, language);
  const [user, setUser] = useState<User | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [mode, setMode] = useState<AuthMode>("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!auth) {
      setIsCheckingSession(false);
      return;
    }

    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setIsCheckingSession(false);
    });
  }, []);

  if (isCheckingSession) {
    return (
      <main className="authShell">
        <section className="authPanel">
          <h1>Nova Areas</h1>
          <p className="emptyText">{l("Comprobando sesion...")}</p>
        </section>
      </main>
    );
  }

  if (user) return <>{children(user)}</>;

  async function submitEmailAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!auth) {
      setError(l("Firebase no esta configurado todavia."));
      return;
    }

    const cleanName = fullName.trim();
    const cleanEmail = email.trim();

    if (mode === "register" && cleanName.length < 3) {
      setError(l("Introduce tu nombre completo para registrarte."));
      return;
    }

    if (!cleanEmail || password.length < 6) {
      setError(l("Introduce un email valido y una contrasena de al menos 6 caracteres."));
      return;
    }

    try {
      setIsSubmitting(true);

      if (mode === "register") {
        const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(credential.user, { displayName: cleanName });
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      }
    } catch (authError) {
      setError(getAuthErrorMessage(authError, language));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitGoogleAuth() {
    setError("");

    if (!auth || !googleProvider) {
      setError(l("Firebase no esta configurado todavia."));
      return;
    }

    try {
      setIsSubmitting(true);
      await signInWithPopup(auth, googleProvider);
    } catch (authError) {
      setError(getAuthErrorMessage(authError, language));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="authShell">
      <section className="authPanel">
        <div className="authHeader">
          <h1>Nova Areas</h1>
          <p>{l("Inicia sesion para continuar.")}</p>
        </div>

        {!isFirebaseConfigured && (
          <p className="warningText">
            {l("Falta configurar Firebase. Anade las variables VITE_FIREBASE_API_KEY y VITE_FIREBASE_APP_ID del proyecto nova-areas.")}
          </p>
        )}

        <div className="authModeTabs">
          <button className={mode === "login" ? "selected" : ""} onClick={() => setMode("login")} type="button">
            {l("Iniciar sesion")}
          </button>
          <button className={mode === "register" ? "selected" : ""} onClick={() => setMode("register")} type="button">
            {l("Registrarse")}
          </button>
        </div>

        <button className="googleButton" disabled={isSubmitting} onClick={submitGoogleAuth}>
          {l("Continuar con Google")}
        </button>

        <form className="authForm" onSubmit={submitEmailAuth}>
          {mode === "register" && (
            <label>
              {l("Nombre completo")}
              <input
                autoComplete="name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder={l("Nombre y apellidos")}
              />
            </label>
          )}
          <label>
            {l("Email")}
            <input
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="tu@email.com"
              type="email"
            />
          </label>
          <label>
            {l("Contrasena")}
            <input
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={l("Mínimo 6 caracteres")}
              type="password"
            />
          </label>
          {error && <p className="warningText">{error}</p>}
          <button className="primary" disabled={isSubmitting} type="submit">
            {mode === "register" ? l("Crear cuenta") : l("Iniciar sesion")}
          </button>
        </form>
      </section>
    </main>
  );
}

function getAuthErrorMessage(error: unknown, language: Language) {
  const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";

  const messages: Record<string, string> = {
    "auth/email-already-in-use": "Ya existe una cuenta con ese email.",
    "auth/invalid-email": "El email no es valido.",
    "auth/invalid-credential": "Email o contrasena incorrectos.",
    "auth/popup-closed-by-user": "Se ha cerrado la ventana de Google antes de completar el acceso.",
    "auth/weak-password": "La contrasena debe tener al menos 6 caracteres.",
  };

  return translateLiteral(messages[code] ?? "No se ha podido completar el acceso.", language);
}
