import http from 'node:http';
import next from 'next';
import { WebSocketServer } from 'ws';
import { handleMultiplayerWsConnection } from './src/server/multiplayerHub';

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOST || '0.0.0.0';
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = http.createServer((req, res) => {
    handle(req, res);
  });

  const wss = new WebSocketServer({ noServer: true });
  wss.on('connection', (ws) => {
    handleMultiplayerWsConnection(ws);
  });

  const nextUpgradeHandler = app.getUpgradeHandler();
  server.on('upgrade', (req, socket, head) => {
    const url = req.url || '';
    if (url.startsWith('/api/ws')) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else {
      nextUpgradeHandler(req, socket, head);
    }
  });

  server.listen(port, hostname, () => {
    console.log(`> GeoPath ready on http://localhost:${port} (WebSockets on /api/ws)`);
  });
});
