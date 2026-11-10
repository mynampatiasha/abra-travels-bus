import { type CanActivate, Injectable } from '@nestjs/common';
import { ApiException } from '../../common/errors/api-exception';
import { isAuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequestContextService } from '../../common/request-context/request-context.service';

/**
 * The admin settlements endpoints show every operator's money, so only Abra staff may call them.
 * An operator holds settlements.read and settlements.export too (for its OWN settlements, on the
 * /client/settlements endpoints), and holding the key must never open the admin side.
 */
@Injectable()
export class PlatformStaffOnlyGuard implements CanActivate {
  canActivate(): boolean {
    const actor = RequestContextService.actor();
    if (!isAuthenticatedUserActor(actor) || actor.userType !== 'STAFF') {
      throw new ApiException('PERMISSION_DENIED', 'Only Abra staff can use the admin settlements.');
    }
    return true;
  }
}
