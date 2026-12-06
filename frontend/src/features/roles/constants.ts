export const SYSTEM_ROLE_CODES: readonly string[] = [
  "ADMINISTRADOR",
  "ESTADISTICA",
  "FACTURACION",
  "COOR_ESTADISTICA",
  "AUX_ESTADISTICA",
  "COOR_FACTURACION",
  "AUX_FACTURACION",
  "COOR_ASESORES",
  "AUX_ASESORES",
];
export const ADMINISTRATOR_CODE = "ADMINISTRADOR";
// RoleCreate/RoleUpdate's Description contract in the backend IAM HTTP schemas.
export const ROLE_DESCRIPTION_MAX_LENGTH = 255;
export const canDeleteRole = (codigo: string) => !SYSTEM_ROLE_CODES.includes(codigo);
