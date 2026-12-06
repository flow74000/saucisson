import fs from 'fs';
import http, { type IncomingMessage, type ServerResponse } from 'http';
import net from 'net';
import { extname, join, normalize, resolve } from 'path';
import { HTTP_WIDGET_HOST, HTTP_WIDGET_PORT } from '../shared/types';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export interface HttpWidgetServerOptions {
  host?: string;
  port?: number;
  getPublicObsConfig?: () => unknown;
}

export class HttpWidgetServer {
  private server: http.Server | null = null;
  private readonly host: string;
  private readonly port: number;
  private readonly staticRoot: string;
  private readonly getPublicObsConfig?: () => unknown;

  constructor(options: HttpWidgetServerOptions = {}) {
    this.host = options.host ?? HTTP_WIDGET_HOST;
    this.port = options.port ?? HTTP_WIDGET_PORT;
    this.staticRoot = resolve(__dirname, '../renderer');
    this.getPublicObsConfig = options.getPublicObsConfig;
  }

  public start(): void {
    if (this.server) {
      return;
    }

    const srv = http.createServer((req, res) => {
      this.handleRequest(req, res);
    });

    // Supporte également le relais WebSocket HMR Vite en mode développement
    srv.on('upgrade', (req, socket, head) => {
      const devUrlStr = process.env['ELECTRON_RENDERER_URL'];
      if (!devUrlStr) {
        socket.destroy();
        return;
      }

      try {
        const target = new URL(devUrlStr);
        const targetPort = Number(target.port) || 5173;
        const upstream = net.connect(targetPort, target.hostname, () => {
          const reqLine = `${req.method ?? 'GET'} ${req.url ?? '/'} HTTP/${req.httpVersion}\r\n`;
          const headerLines = Object.entries(req.headers)
            .map(([k, v]) =>
              `${k}: ${Array.isArray(v) ? v.join(', ') : (v ?? '')}`
            )
            .join('\r\n');
          upstream.write(`${reqLine}${headerLines}\r\n\r\n`);
          if (head.byteLength > 0) {
            upstream.write(head);
          }
          upstream.pipe(socket);
          socket.pipe(upstream);
        });

        upstream.on('error', () => socket.destroy());
        socket.on('error', () => upstream.destroy());
      } catch {
        socket.destroy();
      }
    });

    srv.on('error', (err: NodeJS.ErrnoException) => {
      console.error(
        `[HttpWidgetServer] Erreur sur http://${this.host}:${this.port} :`,
        err.message
      );
    });

    srv.listen(this.port, this.host, () => {
      console.info(
        `[HttpWidgetServer] Widgets OBS disponibles sur http://${this.host}:${this.port}`
      );
    });

    this.server = srv;
  }

  public stop(): void {
    if (!this.server) {
      return;
    }
    const srv = this.server;
    this.server = null;
    srv.close();
    srv.closeAllConnections?.();
  }

  private handleRequest(req: IncomingMessage, res: ServerResponse): void {
    const rawUrl = req.url ?? '/';
    const pathname = rawUrl.split('?')[0] || '/';

    // Endpoint léger en lecture seule permettant aux widgets OBS de récupérer les réglages visuels (ex. Ladder 5v5) sans IPC
    if (pathname === '/api/obs-config' && this.getPublicObsConfig) {
      const payload = JSON.stringify(this.getPublicObsConfig());
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(payload);
      return;
    }

    const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
    if (devServerUrl) {
      this.proxyToViteDevServer(devServerUrl, req, res);
      return;
    }

    this.serveStaticFile(pathname, res);
  }

  private proxyToViteDevServer(
    devServerBaseUrl: string,
    clientReq: IncomingMessage,
    clientRes: ServerResponse
  ): void {
    try {
      const targetBase = new URL(devServerBaseUrl);
      const upstreamReq = http.request(
        {
          hostname: targetBase.hostname,
          port: Number(targetBase.port) || 5173,
          path: clientReq.url ?? '/',
          method: clientReq.method ?? 'GET',
          headers: {
            ...clientReq.headers,
            host: targetBase.host,
          },
        },
        (upstreamRes) => {
          clientRes.writeHead(upstreamRes.statusCode ?? 200, upstreamRes.headers);
          upstreamRes.pipe(clientRes);
        }
      );

      upstreamReq.on('error', (err) => {
        if (!clientRes.headersSent) {
          clientRes.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        clientRes.end(`Serveur Vite inaccessible : ${err.message}`);
      });

      clientReq.pipe(upstreamReq);
    } catch {
      clientRes.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      clientRes.end('Erreur interne du proxy OBS.');
    }
  }

  private serveStaticFile(pathname: string, res: ServerResponse): void {
    const decodedPath = decodeURIComponent(pathname);
    const relativeTarget =
      decodedPath === '/' ? 'index.html' : normalize(decodedPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const resolvedFile = resolve(join(this.staticRoot, relativeTarget));

    // Protection stricte contre toute traversée de répertoire hors de out/renderer
    if (!resolvedFile.startsWith(this.staticRoot)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Accès interdit');
      return;
    }

    let fileToServe = resolvedFile;
    if (!fs.existsSync(fileToServe) || fs.statSync(fileToServe).isDirectory()) {
      fileToServe = join(this.staticRoot, 'index.html');
    }

    if (!fs.existsSync(fileToServe)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Fichier renderer introuvable');
      return;
    }

    const ext = extname(fileToServe).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });

    const stream = fs.createReadStream(fileToServe);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500);
      }
      res.end();
    });
    stream.pipe(res);
  }
}
