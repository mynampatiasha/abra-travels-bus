import cors from 'cors';
import { AppConfigService, LOCAL_DEVELOPMENT_ORIGIN } from '../app-config.service';
import { type AppEnvironment } from '../environment.schema';

const CONFIGURED = ['http://localhost:5001', 'https://admin.abratravels.in'];

function configFor(nodeEnv: AppEnvironment['NODE_ENV']): AppConfigService {
  return new AppConfigService({
    NODE_ENV: nodeEnv,
    CORS_ALLOWED_ORIGINS: CONFIGURED,
  } as unknown as AppEnvironment);
}

/** Runs the real `cors` middleware (used by Nest and Socket.IO) and returns the allowed origin. */
function allowedOrigin(origins: (string | RegExp)[], requestOrigin: string): string | undefined {
  const headers: Record<string, string> = {};
  const response = {
    getHeader: (name: string) => headers[name.toLowerCase()],
    setHeader: (name: string, value: string) => {
      headers[name.toLowerCase()] = value;
    },
    end: () => undefined,
  };
  cors({ origin: origins, credentials: true })(
    { method: 'GET', headers: { origin: requestOrigin } },
    response,
    () => undefined,
  );
  return headers['access-control-allow-origin'];
}

describe('AppConfigService.corsAllowedOrigins', () => {
  it('in development adds any local port to the configured origins', () => {
    const origins = configFor('development').corsAllowedOrigins;
    expect(origins).toEqual([...CONFIGURED, LOCAL_DEVELOPMENT_ORIGIN]);
    for (const origin of [
      'http://localhost:61234',
      'http://127.0.0.1:5005',
      'http://localhost',
      'http://localhost:5001',
    ]) {
      expect(allowedOrigin(origins, origin)).toBe(origin);
    }
  });

  it('in development still rejects other hosts and look-alike origins', () => {
    const origins = configFor('development').corsAllowedOrigins;
    for (const origin of [
      'http://evil.example',
      'https://localhost:5001',
      'http://localhost.evil.example',
      'http://localhost:5001.evil.example',
      'http://evil.example/http://localhost:5001',
    ]) {
      expect(allowedOrigin(origins, origin)).toBeUndefined();
    }
  });

  it.each(['test', 'staging', 'production'] as const)(
    'in %s keeps only the configured list',
    (nodeEnv) => {
      const origins = configFor(nodeEnv).corsAllowedOrigins;
      expect(origins).toEqual(CONFIGURED);
      expect(allowedOrigin(origins, 'http://localhost:61234')).toBeUndefined();
      expect(allowedOrigin(origins, 'http://localhost:5001')).toBe('http://localhost:5001');
    },
  );
});
