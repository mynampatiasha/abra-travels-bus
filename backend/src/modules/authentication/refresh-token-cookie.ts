import { type Request, type Response } from 'express';
import { ApiException } from '../../common/errors/api-exception';
import { type AppConfigService } from '../../config/app-config.service';
import { type AuthenticationResult } from './services/auth-session-issuer.service';

/**
 * Web clients (admin, operator, partner, Flutter web) keep the refresh token in an HttpOnly
 * cookie, where page scripts cannot read it (authentication.md §2). Mobile apps receive it in the
 * response body and keep it in the platform keystore.
 */
export const REFRESH_TOKEN_COOKIE = 'abra_refresh_token';
/** The cookie is sent only to the authentication endpoints, never with ordinary API calls. */
export const REFRESH_TOKEN_COOKIE_PATH = '/api/v1/auth';
/**
 * A request that relies on the cookie must carry this header. Browsers do not attach custom
 * headers to cross-site form posts or image loads, and a cross-origin script needs a CORS
 * preflight that only allowed origins pass — so the cookie cannot be used by another site
 * (CSRF), in addition to SameSite=Strict.
 */
export const WEB_CLIENT_HEADER = 'x-abra-client';
/**
 * Which Abra web app is calling (admin, operator, customer, driver, partner). Cookies ignore the
 * port, so on one host (localhost in development, or one domain in production) every app would
 * otherwise share one refresh cookie: signing into the admin app would sign the bus owner portal
 * into the admin account too. Each app therefore gets its own cookie, named after this header;
 * signing in or out of one app never touches another app's sign-in.
 */
export const WEB_APP_HEADER = 'x-abra-app';
export const WEB_APP_KINDS = ['admin', 'operator', 'customer', 'driver', 'partner'] as const;
export type WebAppKind = (typeof WEB_APP_KINDS)[number];

/** The app named by the request's X-Abra-App header, or undefined (older clients). */
export function webAppOf(request: Pick<Request, 'headers'> | undefined): WebAppKind | undefined {
  const value = request?.headers?.[WEB_APP_HEADER];
  const app = (Array.isArray(value) ? value[0] : value)?.trim().toLowerCase();
  return WEB_APP_KINDS.find((kind) => kind === app);
}

/**
 * The refresh cookie of the calling app: abra_refresh_token_<app>. A client that does not name
 * its app keeps the original shared cookie name.
 */
export function refreshCookieName(request: Pick<Request, 'headers'> | undefined): string {
  const app = webAppOf(request);
  return app === undefined ? REFRESH_TOKEN_COOKIE : `${REFRESH_TOKEN_COOKIE}_${app}`;
}

/** Express keeps the request on the response; unit-test doubles may not. */
function requestOf(response: Response): Request | undefined {
  return (response as Response & { req?: Request }).req;
}

function cookieOptions(config: AppConfigService) {
  const environment = config.get('NODE_ENV');
  const domain = config.get('AUTH_COOKIE_DOMAIN');
  return {
    httpOnly: true,
    // Plain http://localhost in development and test; HTTPS everywhere else
    secure: environment !== 'development' && environment !== 'test',
    sameSite: 'strict' as const,
    path: REFRESH_TOKEN_COOKIE_PATH,
    ...(domain ? { domain } : {}),
  };
}

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator > 0 && part.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(part.slice(separator + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** Refresh token from the body (mobile) or from the cookie (web, with the anti-CSRF header). */
export function refreshTokenFrom(
  request: Request,
  bodyToken: string | undefined,
): string | undefined {
  if (bodyToken !== undefined) return bodyToken;
  // Only the calling app's own cookie counts: another app's sign-in is never used here
  const cookieToken = readCookie(request, refreshCookieName(request));
  if (cookieToken === undefined) return undefined;
  if (request.headers[WEB_CLIENT_HEADER] !== 'web') {
    throw new ApiException('UNAUTHENTICATED', 'Authentication is required');
  }
  return cookieToken;
}

/**
 * For a WEB session: moves the refresh token into the cookie and blanks it in the body.
 * For a MOBILE session: returns the result unchanged.
 */
export function deliverRefreshToken(
  response: Response,
  config: AppConfigService,
  result: AuthenticationResult,
  clientType: 'MOBILE' | 'WEB',
): AuthenticationResult {
  if (clientType !== 'WEB') return result;
  const request = requestOf(response);
  const name = refreshCookieName(request);
  // An app that names itself no longer needs the shared cookie of older builds
  if (name !== REFRESH_TOKEN_COOKIE && readCookie(request!, REFRESH_TOKEN_COOKIE) !== undefined) {
    response.clearCookie(REFRESH_TOKEN_COOKIE, cookieOptions(config));
  }
  response.cookie(name, result.refreshToken, {
    ...cookieOptions(config),
    expires: new Date(result.refreshTokenExpiresAt),
  });
  return { ...result, refreshToken: '' };
}

/** True when a failed renewal means the sign-in is over (refused, or the account may not sign in). */
export function endsSignIn(error: unknown): boolean {
  if (!(error instanceof ApiException)) return false;
  const status = error.status;
  return status === 401 || status === 403;
}

/** Clears the calling app's refresh cookie only; the other apps stay signed in. */
export function clearRefreshTokenCookie(response: Response, config: AppConfigService): void {
  response.clearCookie(refreshCookieName(requestOf(response)), cookieOptions(config));
}
