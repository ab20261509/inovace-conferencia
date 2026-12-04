import http from 'http';
import './presentation/http/types.js';
import { appConfig } from './infrastructure/config/env.js';
import { buildApp } from './container.js';
import { getWebSocketService } from './infrastructure/websocket/WebSocketService.js';

/**
 * Entry point da aplicação
 * Inicializa o servidor HTTP e o serviço de WebSocket para alertas
 */
async function bootstrap(): Promise<void> {
  try {
    const app = await buildApp();
    const server = http.createServer(app);

    // Inicializar WebSocket na mesma porta HTTP do BFF
    const wsService = getWebSocketService();
    wsService.init(server);

    server.listen(appConfig.port, () => {
      console.log(`
╔════════════════════════════════════════╗
║  Backend BFF iniciado com sucesso      ║
║  Porta: ${appConfig.port}                         ║
║  Ambiente: ${appConfig.nodeEnv}            ║
║  Gateway: ${appConfig.gateway.url}
║                                        ║
║  HTTP: http://localhost:${appConfig.port}          ║
║  WS:   ws://localhost:${appConfig.port}/ws-alertas  ║
╚════════════════════════════════════════╝
      `);
    });
  } catch (error) {
    console.error('Erro ao iniciar servidor:', error);
    process.exit(1);
  }
}

bootstrap();
