import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppConfigService } from '../../config/app-config.service';
import { MAX_SEATS_PER_HOLD, SEAT_HOLD_SECONDS } from '../inventory/seat_locks_customer.service';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { SEARCH_HORIZON_DAYS } from '../trips/services/travel-date';

/** The booking and sign-in rules the server applies to everyone, as they stand now. */
export interface PlatformRulesView {
  booking: {
    /** How long chosen seats are held while the customer pays. */
    seatHoldSeconds: number;
    maxSeatsPerBooking: number;
    /** How many days ahead customers can search and book. */
    advanceBookingDays: number;
  };
  security: {
    mfaRequiredForStaff: boolean;
    /** How long a sign-in lasts before the app renews it quietly. */
    accessTokenMinutes: number;
    /** After this many days staff sign in again. */
    staffSessionDays: number;
    customerSessionDays: number;
    /** Wrong passwords in a row before the account waits. */
    maxFailedSignIns: number;
    lockoutMinutes: number;
    otpValidMinutes: number;
  };
}

@ApiTags('settings')
@Controller('admin/platform-rules')
export class PlatformRulesAdminController {
  constructor(private readonly config: AppConfigService) {}

  @Get()
  @RequirePermission('settings.read')
  @ApiOperation({
    summary: 'Booking and sign-in rules',
    description: 'Requires settings.read. The rules the server applies now; they change only with a release.',
  })
  rules(): PlatformRulesView {
    return {
      booking: {
        seatHoldSeconds: SEAT_HOLD_SECONDS,
        maxSeatsPerBooking: MAX_SEATS_PER_HOLD,
        advanceBookingDays: SEARCH_HORIZON_DAYS,
      },
      security: {
        mfaRequiredForStaff: this.config.get('MFA_REQUIRED_FOR_STAFF'),
        accessTokenMinutes: Math.round(this.config.get('JWT_ACCESS_TTL_SECONDS') / 60),
        staffSessionDays: this.config.get('REFRESH_TOKEN_TTL_DAYS_STAFF'),
        customerSessionDays: this.config.get('REFRESH_TOKEN_TTL_DAYS'),
        maxFailedSignIns: this.config.get('LOGIN_MAX_FAILED_ATTEMPTS'),
        lockoutMinutes: Math.round(this.config.get('LOGIN_LOCKOUT_SECONDS') / 60),
        otpValidMinutes: Math.round(this.config.get('OTP_TTL_SECONDS') / 60),
      },
    };
  }
}
