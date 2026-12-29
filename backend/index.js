require('dotenv').config();

const { app, httpServer, errorHandler } = require('./app');
const { pool } = require('./db');
const { ensureSandboxReady } = require('./lib/sandbox');
const { retryWebhookEvents } = require('./lib/whatsappSafeguards');
const whatsappRoutes = require('./routes/whatsapp');
const { runMigrations } = require('./scripts/migrate');
const { syncGeoCatalog } = require('./lib/geo');
const { initWhatsAppInboxWebSocketGateway } = require('./lib/whatsapp');

// Mount order matters where path patterns overlap:
// routes/auth (/api/users/sales) must precede routes/adminUsers (/api/users/:id).
const routers = [
  require('./routes/whatsapp'),
  require('./routes/auth'),
  require('./routes/customerMenu'),
  require('./routes/quotes'),
  require('./routes/timeoff'),
  require('./routes/calendar'),
  require('./routes/projects'),
  require('./routes/expenses'),
  require('./routes/stock'),
  require('./routes/procurement'),
  require('./routes/marketing'),
  require('./routes/adminUsers'),
  require('./routes/loginAudit'),
  require('./routes/performance'),
  require('./routes/catalogAdmin'),
  require('./routes/production'),
  require('./routes/adminStats'),
  require('./routes/rentabilidad'),
  require('./routes/lineStats'),
  require('./routes/campaignStats'),
  require('./routes/siteStats'),
  require('./routes/siteQuotes'),
  require('./routes/adminBrief'),
  require('./routes/ai'),
  require('./routes/qc'),
  require('./routes/profile'),
  require('./routes/customers'),
  require('./routes/nav'),
  require('./routes/campaigns'),
  require('./routes/promos'),
  require('./routes/careers'),
  require('./routes/site'),
  require('./routes/training'),
  require('./routes/dayplan'),
  require('./routes/incentivos'),
  require('./routes/quoteShortcuts'),
  require('./routes/planning'),
  require('./routes/areaPanels'),
  require('./routes/overview'),
  require('./routes/geo'),
  require('./routes/delivery'),
  require('./routes/sandbox'),
  require('./routes/push'),
  require('./routes/whatsappCalls')
];

for (const router of routers) {
  app.use(router);
}
app.use(errorHandler);

const PORT = process.env.PORT || 4000;
const startServer = async () => {
  await runMigrations(pool);
  await ensureSandboxReady();
  await syncGeoCatalog();
  initWhatsAppInboxWebSocketGateway(httpServer);
  httpServer.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
  // Reintenta eventos de WhatsApp que fallaron o quedaron a medias.
  const retryWhatsApp = () => retryWebhookEvents(whatsappRoutes.processWhatsAppWebhookPayload)
    .catch((err) => console.error('WhatsApp webhook: reintento falló:', err.message));
  setTimeout(retryWhatsApp, 15000).unref();
  setInterval(retryWhatsApp, 2 * 60 * 1000).unref();
};

void startServer();
