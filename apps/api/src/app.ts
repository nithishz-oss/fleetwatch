import express, { Router, json, type Express } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { RATE_LIMITS } from '@fleet/contracts';
import type { Db } from '@fleet/db';
import type { Config } from './config';
import { requireAuth } from './shared/auth';
import { errorHandler, notFoundHandler } from './shared/errorHandler';
import type { AuthedRequest } from './shared/http';
import { logger } from './shared/logger';
import { readWriteRateLimit } from './shared/rateLimit';
import { checkOriginOnWrites, requestId } from './shared/security';
import { createAlertsService } from './features/alerts/alerts.service';
import { alertsRoutes } from './features/alerts/alerts.routes';
import { createAlertRulesService } from './features/alert-rules/alert-rules.service';
import { alertRulesRoutes } from './features/alert-rules/alert-rules.routes';
import { createAuthService } from './features/auth/auth.service';
import { authRoutes } from './features/auth/auth.routes';
import { createDashboardService } from './features/dashboard/dashboard.service';
import { dashboardRoutes } from './features/dashboard/dashboard.routes';
import { createEmailHistoryService } from './features/email-history/email-history.service';
import { emailHistoryRoutes } from './features/email-history/email-history.routes';
import { createHistoryService } from './features/history/history.service';
import { historyRoutes } from './features/history/history.routes';
import { createIngestService } from './features/ingest/ingest.service';
import { ingestRoutes } from './features/ingest/ingest.routes';
import { createLiveUpdates } from './features/live-updates/live-updates';
import { createQualityRulesService } from './features/quality-rules/quality-rules.service';
import { qualityRulesRoutes } from './features/quality-rules/quality-rules.routes';
import { createSettingsService } from './features/settings/settings.service';
import { settingsRoutes } from './features/settings/settings.routes';
import { createTestDataService } from './features/test-data/test-data.service';
import { testDataRoutes } from './features/test-data/test-data.routes';
import { createUsersService } from './features/users/users.service';
import { usersRoutes } from './features/users/users.routes';
import { createVesselsService } from './features/vessels/vessels.service';
import { vesselsRoutes } from './features/vessels/vessels.routes';

/** Builds the email-domain check used when saving rules/users (off for the demo). */
function emailDomainCheck(config: Config) {
  return (email: string) => {
    if (!config.emailDomainCheckEnabled) return true;
    return config.allowedEmailDomains.includes(email.split('@')[1]?.toLowerCase() ?? '');
  };
}

function buildFeatureRouter(db: Db, config: Config) {
  const emailDomainAllowed = emailDomainCheck(config);
  const alerts = createAlertsService({ db });
  const router = Router();
  router.use(dashboardRoutes(createDashboardService({ db, alerts })));
  router.use(vesselsRoutes(createVesselsService({ db, alerts })));
  router.use(historyRoutes(createHistoryService({ db })));
  router.use(alertsRoutes(alerts));
  router.use(alertRulesRoutes(createAlertRulesService({ db, appBaseUrl: config.appBaseUrl, emailDomainAllowed })));
  router.use(qualityRulesRoutes(createQualityRulesService({ db })));
  router.use(usersRoutes(createUsersService({ db, emailDomainAllowed })));
  router.use(settingsRoutes(createSettingsService({ db, realtimeEnabled: config.realtimeEnabled, evaluatorIntervalSeconds: config.evaluatorIntervalSeconds })));
  router.use(emailHistoryRoutes(createEmailHistoryService({ db })));
  router.use(testDataRoutes(createTestDataService({ db })));
  return router;
}

/** Wires middleware and feature routes. Exported for integration tests. */
export function createApp(db: Db, config: Config): { app: Express; startBackground: () => void } {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(requestId);
  app.use(pinoHttp({
    logger,
    genReqId: (req) => (req as unknown as { id: string }).id,
    customProps: (req) => ({ userId: (req as AuthedRequest).actor?.id }),
    autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/readyz' },
  }));

  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
  app.get('/readyz', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'database unreachable' });
    }
  });

  const api = Router();
  api.use(ingestRoutes(createIngestService({ db }), config.ingestApiKey));
  api.use(json({ limit: '100kb' }), cookieParser(), checkOriginOnWrites(config.allowedOrigins));
  const authenticate = requireAuth(db, config.jwtSecret);
  api.use(authRoutes({ service: createAuthService({ db }), jwtSecret: config.jwtSecret, isProduction: config.isProduction, requireAuth: authenticate }));
  api.use(authenticate, readWriteRateLimit(RATE_LIMITS.readsPerMinute, RATE_LIMITS.writesPerMinute));

  const liveUpdates = config.realtimeEnabled ? createLiveUpdates(config.databaseUrl) : null;
  if (liveUpdates) api.use(liveUpdates.router);
  api.use(buildFeatureRouter(db, config));

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return { app, startBackground: () => liveUpdates?.start() };
}
