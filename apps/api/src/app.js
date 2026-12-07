import express, { Router, json } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { RATE_LIMITS } from '@fleet/contracts';
import { requireAuth } from './shared/auth.js';
import { errorHandler, notFoundHandler } from './shared/errorHandler.js';
import { logger } from './shared/logger.js';
import { readWriteRateLimit } from './shared/rateLimit.js';
import { checkOriginOnWrites, requestId } from './shared/security.js';
import { createAlertsService } from './features/alerts/alerts.service.js';
import { alertsRoutes } from './features/alerts/alerts.routes.js';
import { createAlertRulesService } from './features/alert-rules/alert-rules.service.js';
import { alertRulesRoutes } from './features/alert-rules/alert-rules.routes.js';
import { createAuthService } from './features/auth/auth.service.js';
import { authRoutes } from './features/auth/auth.routes.js';
import { createDashboardService } from './features/dashboard/dashboard.service.js';
import { dashboardRoutes } from './features/dashboard/dashboard.routes.js';
import { createEmailHistoryService } from './features/email-history/email-history.service.js';
import { emailHistoryRoutes } from './features/email-history/email-history.routes.js';
import { createHistoryService } from './features/history/history.service.js';
import { historyRoutes } from './features/history/history.routes.js';
import { createIngestService } from './features/ingest/ingest.service.js';
import { ingestRoutes } from './features/ingest/ingest.routes.js';
import { createLiveUpdates } from './features/live-updates/live-updates.js';
import { createQualityRulesService } from './features/quality-rules/quality-rules.service.js';
import { qualityRulesRoutes } from './features/quality-rules/quality-rules.routes.js';
import { createSettingsService } from './features/settings/settings.service.js';
import { settingsRoutes } from './features/settings/settings.routes.js';
import { createTestDataService } from './features/test-data/test-data.service.js';
import { testDataRoutes } from './features/test-data/test-data.routes.js';
import { createUsersService } from './features/users/users.service.js';
import { usersRoutes } from './features/users/users.routes.js';
import { createVesselsService } from './features/vessels/vessels.service.js';
import { vesselsRoutes } from './features/vessels/vessels.routes.js';

/** Builds the email-domain check used when saving rules/users (off for the demo). */
function emailDomainCheck(config) {
  return (email) => {
    if (!config.emailDomainCheckEnabled) return true;
    return config.allowedEmailDomains.includes(email.split('@')[1]?.toLowerCase() ?? '');
  };
}

function buildFeatureRouter(db, config) {
  const emailDomainAllowed = emailDomainCheck(config);
  const alerts = createAlertsService({ db });
  const router = Router();
  router.use(dashboardRoutes(createDashboardService({ db, alerts })));
  router.use(vesselsRoutes(createVesselsService({ db, alerts })));
  router.use(historyRoutes(createHistoryService({ db })));
  router.use(alertsRoutes(alerts));
  router.use(alertRulesRoutes(createAlertRulesService({ db, appBaseUrl: config.appBaseUrl, emailDomainAllowed })));
  router.use(qualityRulesRoutes(createQualityRulesService({ db, alerts })));
  router.use(usersRoutes(createUsersService({ db, emailDomainAllowed })));
  router.use(
    settingsRoutes(
      createSettingsService({
        db,
        realtimeEnabled: config.realtimeEnabled,
        evaluatorIntervalSeconds: config.evaluatorIntervalSeconds,
      }),
    ),
  );
  router.use(emailHistoryRoutes(createEmailHistoryService({ db })));
  router.use(testDataRoutes(createTestDataService({ db })));
  return router;
}

/** Wires middleware and feature routes. Exported for integration tests. */
export function createApp(db, config) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customProps: (req) => ({ userId: req.actor?.id }),
      autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/readyz' },
    }),
  );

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
  api.use(
    authRoutes({
      service: createAuthService({ db }),
      jwtSecret: config.jwtSecret,
      isProduction: config.isProduction,
      requireAuth: authenticate,
    }),
  );
  api.use(authenticate, readWriteRateLimit(RATE_LIMITS.readsPerMinute, RATE_LIMITS.writesPerMinute));

  const liveUpdates = config.realtimeEnabled ? createLiveUpdates(config.databaseUrl) : null;
  if (liveUpdates) api.use(liveUpdates.router);
  api.use(buildFeatureRouter(db, config));

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return { app, startBackground: () => liveUpdates?.start() };
}
