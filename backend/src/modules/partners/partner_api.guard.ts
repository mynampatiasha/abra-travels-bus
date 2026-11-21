import {
  type CallHandler,
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectConnection } from '@nestjs/mongoose';
import { type Request, type Response } from 'express';
import { type Connection, Types } from 'mongoose';
import { catchError, type Observable, tap, throwError } from 'rxjs';
import { ApiException } from '../../common/errors/api-exception';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import {
  type ApiScope,
  ApiClientsCoreService,
  type PartnerClientContext,
} from '../api-clients/api_clients_core.service';

/*
 * The partner API door (architecture.md: PartnerClientGuard). Partner endpoints are public to the
 * user sign-in guard and are protected here instead: a signed request (X-Abra-Key, X-Abra-Timestamp,
 * X-Abra-Signature), the scope the endpoint needs, and the key's own rate limit per minute.
 * Every partner call is written to api_request_logs (kept 90 days) for API monitoring.
 */

export const REQUIRED_SCOPE = 'abra:partnerScope';
/** The scope a partner endpoint needs. */
export const RequireScope = (scope: ApiScope) => SetMetadata(REQUIRED_SCOPE, scope);

type PartnerRequest = Request & { rawBody?: Buffer; partnerClient?: PartnerClientContext };

/** The verified partner of the request (set by PartnerApiGuard). */
export const CurrentPartner = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const request = context.switchToHttp().getRequest<PartnerRequest>();
  if (!request.partnerClient)
    throw new ApiException('UNAUTHENTICATED', 'The request signature is missing or not valid.');
  return request.partnerClient;
});

@Injectable()
export class PartnerApiGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly clients: ApiClientsCoreService,
    private readonly rateLimiter: RateLimiterService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const started = Date.now();
    try {
      return await this.check(context);
    } catch (error) {
      // A refused call never reaches the interceptor, so it is logged here
      const request = context.switchToHttp().getRequest<PartnerRequest>();
      // A refused call with a known key id still counts for that partner's monitoring
      const keyId = request.headers['x-abra-key'];
      const known =
        !request.partnerClient && typeof keyId === 'string' && keyId.length < 100
          ? await this.connection
              .collection<{ _id: Types.ObjectId; partnerId: Types.ObjectId }>('api_clients')
              .findOne({ keyId }, { projection: { partnerId: 1 } })
          : null;
      writeRequestLog(
        this.connection,
        request,
        error instanceof ApiException ? error.status : 500,
        started,
        error instanceof ApiException ? error.code : 'INTERNAL_ERROR',
        known ? { apiClientId: known._id, partnerId: known.partnerId } : undefined,
      );
      throw error;
    }
  }

  private async check(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PartnerRequest>();
    const header = (name: string) => {
      const value = request.headers[name];
      return Array.isArray(value) ? value[0] : value;
    };
    const client = await this.clients.verify({
      keyId: header('x-abra-key'),
      timestamp: header('x-abra-timestamp'),
      nonce: header('x-abra-nonce'),
      signature: header('x-abra-signature'),
      method: request.method,
      pathWithQuery: request.originalUrl,
      body: request.rawBody ?? '',
    });
    request.partnerClient = client;

    const scope = this.reflector.getAllAndOverride<ApiScope | undefined>(REQUIRED_SCOPE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!scope)
      throw new Error('A partner endpoint must declare the scope it needs (@RequireScope)');
    if (!client.scopes.includes(scope)) {
      throw new ApiException('SCOPE_MISSING', `This API key does not have the ${scope} scope.`, {
        scope,
      });
    }

    const decision = await this.rateLimiter.hit(
      this.rateLimiter.key('partner', 'api', client.apiClientId.toHexString()),
      client.rateLimitPerMinute,
      60,
    );
    if (!decision.allowed) {
      throw new ApiException(
        'RATE_LIMITED',
        'Too many requests for this API key. Please slow down.',
        {
          retryAfterSeconds: decision.retryAfterSeconds,
        },
      );
    }
    return true;
  }
}

/** One api_request_logs row per partner call, success or failure. Never blocks or fails the answer. */
function writeRequestLog(
  connection: Connection,
  request: PartnerRequest,
  statusCode: number,
  started: number,
  errorCode?: string,
  keyOwner?: { apiClientId: Types.ObjectId; partnerId: Types.ObjectId },
): void {
  const route = (request.route as { path?: string } | undefined)?.path ?? request.path;
  void connection
    .collection('api_request_logs')
    .insertOne({
      _id: new Types.ObjectId(),
      ...(request.partnerClient
        ? {
            apiClientId: request.partnerClient.apiClientId,
            partnerId: request.partnerClient.partnerId,
          }
        : (keyOwner ?? {})),
      method: request.method,
      route,
      statusCode,
      durationMs: Date.now() - started,
      ...(errorCode ? { errorCode } : {}),
      requestId: String(request.headers['x-request-id'] ?? ''),
      at: new Date(),
    })
    .catch(() => undefined);
}

@Injectable()
export class PartnerRequestLogInterceptor implements NestInterceptor {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  private write(
    request: PartnerRequest,
    statusCode: number,
    started: number,
    errorCode?: string,
  ): void {
    writeRequestLog(this.connection, request, statusCode, started, errorCode);
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const started = Date.now();
    const request = context.switchToHttp().getRequest<PartnerRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    return next.handle().pipe(
      tap(() => this.write(request, response.statusCode, started)),
      catchError((error: unknown) => {
        const status = error instanceof ApiException ? error.status : 500;
        const code = error instanceof ApiException ? error.code : 'INTERNAL_ERROR';
        this.write(request, status, started, code);
        return throwError(() => error);
      }),
    );
  }
}

/** Creates the 90-day expiry of the request log. */
export async function ensureRequestLogIndexes(connection: Connection): Promise<void> {
  const logs = connection.collection('api_request_logs');
  await logs.createIndex({ apiClientId: 1, at: -1 });
  await logs.createIndex({ partnerId: 1, at: -1 });
  await logs.createIndex({ at: 1 }, { expireAfterSeconds: 90 * 86_400 });
}
