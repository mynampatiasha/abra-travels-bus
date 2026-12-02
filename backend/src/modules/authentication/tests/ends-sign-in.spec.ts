import { ApiException } from '../../../common/errors/api-exception';
import { endsSignIn } from '../refresh-token-cookie';

describe('when a failed web renewal deletes the sign-in cookie', () => {
  it('does when the server has ended the sign-in', () => {
    expect(endsSignIn(new ApiException('UNAUTHENTICATED', 'no'))).toBe(true);
    expect(endsSignIn(new ApiException('ACCOUNT_DISABLED', 'no'))).toBe(true);
  });

  it('keeps it for two renewals at once and for passing faults', () => {
    expect(endsSignIn(new ApiException('REFRESH_IN_PROGRESS', 'again'))).toBe(false);
    expect(endsSignIn(new ApiException('RATE_LIMITED', 'slow down'))).toBe(false);
    expect(endsSignIn(new ApiException('SERVICE_UNAVAILABLE', 'later'))).toBe(false);
    expect(endsSignIn(new Error('the database did not answer'))).toBe(false);
  });
});
