import { createApp } from './bootstrap.js';
import { readConfig } from './config.js';

const config = readConfig();
const app = await createApp(config);
app.enableShutdownHooks();
await app.listen(config.PORT, '0.0.0.0');
