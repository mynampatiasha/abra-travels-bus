import { type AppEnvironment } from './environment.schema';

/** Any port on this machine, plain http: the browser origin of a local `flutter run`. */
export const LOCAL_DEVELOPMENT_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/**
 * Typed, validated configuration. Inject this instead of reading `process.env`.
 * Never log the whole configuration — it contains secrets.
 */
export class AppConfigService {
  constructor(private readonly values: AppEnvironment) {}

  get<Key extends keyof AppEnvironment>(key: Key): AppEnvironment[Key] {
    return this.values[key];
  }

  get isProduction(): boolean {
    return this.values.NODE_ENV === 'production';
  }

  /**
   * Origins allowed by CORS (HTTP and Socket.IO): CORS_ALLOWED_ORIGINS, plus in development any
   * http://localhost or http://127.0.0.1 port, so `flutter run -d chrome` works on the random
   * port Flutter picks. Test, staging and production keep only the configured list.
   */
  get corsAllowedOrigins(): (string | RegExp)[] {
    const configured = [...this.values.CORS_ALLOWED_ORIGINS];
    if (this.values.NODE_ENV !== 'development') return configured;
    return [...configured, LOCAL_DEVELOPMENT_ORIGIN];
  }

  /** Swagger UI: on by default outside production, rejected by validation in production. */
  get apiDocsEnabled(): boolean {
    return this.values.API_DOCS_ENABLED ?? !this.isProduction;
  }
}
