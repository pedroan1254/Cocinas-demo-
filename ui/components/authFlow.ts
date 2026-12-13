import { fetchSession, logout, onSessionIssue } from "../api";
import { auth, signedInAs } from "./auth";
import { mountAccountMenu } from "./accountMenu";
import { createLoginDialog } from "./loginDialog";
import { createPasswordDialog } from "./passwordDialog";
import { toast } from "./toast";

/**
 * Une el estado de sesión con los diálogos y la cabecera:
 * acceso, cambio de contraseña (obligatorio o voluntario), salida y reanudación
 * de la acción que el usuario tenía pendiente.
 */
export function createAuthFlow(accountHost: HTMLElement) {
  const resume = () => auth.takePending()?.();

  const loginDialog = createLoginDialog({
    onSuccess: (info) => {
      auth.setUser(info);
      toast(signedInAs(info.tenantName) + ".", "success");
      if (info.mustChangePassword) passwordDialog.open(true);
      else resume();
    },
    onDismiss: () => auth.clearPending(),
  });

  const passwordDialog = createPasswordDialog({
    onDone: () => {
      auth.passwordChanged();
      toast("Contraseña cambiada.", "success");
      resume();
    },
    onSignOut: () => void signOut(),
    onDismiss: () => {
      // Cierre voluntario sin cambiar: si había algo pendiente por un cambio obligatorio, no aplica.
      if (!auth.get().mustChange) return;
      auth.clearPending();
    },
  });

  async function signOut() {
    await logout();
    auth.clearPending();
    auth.setAnon();
    toast("Has cerrado sesión.", "info");
  }

  mountAccountMenu(accountHost, {
    store: auth,
    onLogin: () => loginDialog.open(),
    onChangePassword: () => passwordDialog.open(false),
    onSignOut: () => void signOut(),
  });

  // Cualquier llamada de diseño que devuelva 401 o «cambia la contraseña» abre el diálogo correspondiente.
  // Se aplaza un ciclo para que el diálogo de progreso ya se haya cerrado.
  onSessionIssue((issue) => {
    window.setTimeout(() => {
      const s = auth.get();
      if (issue === "login_required") {
        auth.setAnon();
        loginDialog.open();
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
    /**
     * Pide acceso antes de una acción que lo necesita. Devuelve true si se puede seguir ya;
     * si no, guarda `action` y abre el diálogo que toque para reanudarla después.
     */
    require(action: () => void): boolean {
      if (auth.canDesign()) return true;
      auth.setPending(action);
      if (auth.get().status === "user") passwordDialog.open(true);
      else loginDialog.open();
      return false;
    },
    /** Guarda una acción para reanudarla cuando termine el acceso que ya abrió el aviso de sesión. */
    defer(action: () => void) {
      auth.setPending(action);
    },
  };
}
