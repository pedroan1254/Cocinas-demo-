import { fetchSession, logout, onSessionIssue } from "../api";
import { auth, signedInAs } from "./auth";
import { mountAccountMenu } from "./accountMenu";
import { createLoginScreen } from "./loginScreen";
import { createPasswordDialog } from "./passwordDialog";
import { toast } from "./toast";

export interface AuthFlowOpts {
  /** Zona de la barra superior donde va el menú de cuenta. */
  accountHost: HTMLElement;
  /** Contenedor de la pantalla de acceso. */
  loginHost: HTMLElement;
  /** Se llama antes de cerrar sesión (guardar lo pendiente). */
  beforeSignOut?: () => Promise<void>;
  /** Se llama una vez cerrada la sesión. */
  afterSignOut?: () => void;
}

/**
 * Une el estado de sesión con la pantalla de acceso, el cambio de contraseña
 * (obligatorio o voluntario) y la salida. Quién muestra qué lo decide `main.ts`
 * a partir del almacén `auth`.
 */
export function createAuthFlow(opts: AuthFlowOpts) {
  const loginScreen = createLoginScreen(opts.loginHost, {
    onSuccess: (info) => {
      auth.setUser(info);
      toast(signedInAs(info.tenantName) + ".", "success");
      if (info.mustChangePassword) passwordDialog.open(true);
    },
  });

  const passwordDialog = createPasswordDialog({
    onDone: () => {
      auth.passwordChanged();
      toast("Contraseña cambiada.", "success");
    },
    onSignOut: () => void signOut(),
    onDismiss: () => undefined,
  });

  async function signOut() {
    await opts.beforeSignOut?.().catch(() => undefined);
    await logout();
    auth.clearPending();
    auth.setAnon();
    loginScreen.reset();
    opts.afterSignOut?.();
    toast("Has cerrado sesión.", "info");
  }

  mountAccountMenu(opts.accountHost, {
    store: auth,
    onChangePassword: () => passwordDialog.open(false),
    onSignOut: () => void signOut(),
  });

  // Cualquier llamada que devuelva 401 o «cambia la contraseña» lleva a la pantalla correspondiente.
  onSessionIssue((issue) => {
    window.setTimeout(() => {
      const s = auth.get();
      if (issue === "login_required") {
        if (s.status === "anon") return;
        auth.setAnon();
        loginScreen.reset();
      } else {
        auth.setUser({ username: s.username, tenantName: s.tenantName, mustChangePassword: true });
        passwordDialog.open(true);
      }
    }, 0);
  });

  return {
    /** Consulta /me al cargar. Sin sesión (401) es lo normal: sin avisos. */
    async init() {
      const found = await fetchSession();
      if (!found) return void auth.setAnon();
      auth.setUser(found.session);
      if (found.session.mustChangePassword) passwordDialog.open(true);
      return found.quota;
    },
    focusLogin: () => loginScreen.focus(),
  };
}
