import { CanActivate, Injectable } from '@nestjs/common';
import { currentAuthenticatedActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';

/**
 * The /admin endpoints of driver rules and reports show every operator. Operator staff hold the same
 * permission keys for their own company's /client endpoints, so the key alone is not enough here.
 */
@Injectable()
export class PlatformStaffGuard implements CanActivate {
  canActivate(): boolean {
    if (currentAuthenticatedActor().userType !== 'STAFF') {
      throw new ApiException('PERMISSION_DENIED', 'This is only for Abra staff.');
    }
    return true;
  }
}
