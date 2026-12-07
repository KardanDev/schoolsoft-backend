import * as Sentry from '@sentry/nestjs';

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.APP_ENV ?? 'development',
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },
    beforeBreadcrumb: (breadcrumb) =>
      breadcrumb.category?.startsWith('http') ? null : breadcrumb,
    beforeSend(event) {
      if (event.request) {
        event.request = { method: event.request.method };
      }
      return event;
    },
  });
}
