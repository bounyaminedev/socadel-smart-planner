import { createApp } from './app.js';
import { config } from './config.js';

const server = createApp();
await server.prepare();

server.app.listen(config.PORT, config.HOST, () => {
  console.info(`SOCADEL API disponible sur http://${config.HOST}:${config.PORT}`);
});
