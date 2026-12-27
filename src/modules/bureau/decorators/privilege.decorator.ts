import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { PrivilegeGuard } from '../guards/privilege.guard';
import { PRIVILEGE_KEY } from '../privilege-key';
import { Privilege } from '../privileges';

/**
 * Exige un privilège de poste, en plus du rôle ; plusieurs se cumulent.
 *
 * À combiner avec `@Roles(Role.ADMIN)` : le rôle dit qu'on administre la
 * plateforme, le privilège dit ce qu'on a le droit de savoir ou de faire.
 * Les deux gardes s'appliquent, et le plus restrictif l'emporte.
 */
export const ExigePrivilege = (...privileges: Privilege[]) =>
  SetMetadata(PRIVILEGE_KEY, privileges);

/** Toute suppression faite par l'administration passe par ici. */
export const ReserveAuxActionsSensibles = () =>
  applyDecorators(
    UseGuards(PrivilegeGuard),
    ExigePrivilege(Privilege.ACTIONS_SENSIBLES),
  );
