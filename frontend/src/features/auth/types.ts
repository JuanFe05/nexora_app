export type AuthUser = {
  id: string;
  nombre_usuario: string;
  correo: string;
  nombre_completo: string;
  primer_nombre?: string;
  primer_apellido?: string;
  /** Preferencia de apariencia guardada en el servidor; ausente/null = predeterminada. */
  tema?: "light" | "dark" | null;
};

export type LoginInput = { identificador: string; contrasena: string };
export type TokenResponse = {
  access_token: string;
  token_type: string;
  expires_in?: number;
  idle_timeout_seconds?: number;
  warning_seconds?: number;
  session_expires_at?: string;
};
export type LoginResponse = TokenResponse & { usuario: AuthUser; requiere_cambio_contrasena?: boolean };
export type MeResponse = { usuario: AuthUser; roles: string[]; permisos: string[]; requiere_cambio_contrasena?: boolean };
export type AuthState = {
  status: "loading" | "authenticated" | "anonymous";
  user: AuthUser | null;
  roles: string[];
  permissions: string[];
  passwordChangeRequired?: true;
};
