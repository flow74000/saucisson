import { WebSocketServer as WsServer, WebSocket } from 'ws';
import { WS_PORT, type MediaWsMessage } from '../shared/types';
import type { TelemetryProvider } from './telemetry/TelemetryProvider';
import type { WindowsMediaService } from './media/WindowsMediaService';

/**
 * Serveur WebSocket temps réel :
 * - Diffuse les trames TelemetryData à 5 Hz (sans compression locale et avec protection bufferedAmount === 0).
 * - Diffuse les mises à jour média Windows SMTC ({ type: 'media', data }) uniquement lors d'un changement d'état.
 */
export class TelemetryWebSocketServer {
  private wss: WsServer | null = null;
  private unsubscribeTelemetry: (() => void) | null = null;
  private unsubscribeMedia: (() => void) | null = null;
  private readonly provider: TelemetryProvider;
  private readonly mediaService: WindowsMediaService | null;
  private readonly port: number;

  constructor(
    provider: TelemetryProvider,
    mediaService: WindowsMediaService | null = null,
    port: number = WS_PORT
  ) {
    this.provider = provider;
    this.mediaService = mediaService;
    this.port = port;
  }

  public start(): void {
    if (this.wss) {
      return;
    }

    this.wss = new WsServer({
      port: this.port,
      perMessageDeflate: false,
    });

    this.wss.on('connection', (socket: WebSocket) => {
      const latest = this.provider.getLatestTelemetry();
      if (latest && socket.readyState === WebSocket.OPEN && socket.bufferedAmount === 0) {
        socket.send(JSON.stringify(latest));
      }
      if (this.mediaService && socket.readyState === WebSocket.OPEN) {
        const mediaMsg: MediaWsMessage = {
          type: 'media',
          data: this.mediaService.getLatestMedia(),
        };
        socket.send(JSON.stringify(mediaMsg));
      }
    });

    this.wss.on('error', (error: Error) => {
      console.error(`[WebSocketServer] Erreur sur ws://localhost:${this.port}:`, error.message);
    });

    this.unsubscribeTelemetry = this.provider.onTelemetry((data) => {
      if (!this.wss || this.wss.clients.size === 0) {
        return;
      }
      const payload = JSON.stringify(data);
      this.broadcast(payload);
    });

    if (this.mediaService) {
      this.unsubscribeMedia = this.mediaService.onMedia((media) => {
        if (!this.wss || this.wss.clients.size === 0) {
          return;
        }
        const mediaMsg: MediaWsMessage = {
          type: 'media',
          data: media,
        };
        this.broadcast(JSON.stringify(mediaMsg), true);
      });
    }
  }

  private broadcast(payload: string, allowQueued = false): void {
    if (!this.wss) {
      return;
    }

    for (const client of this.wss.clients) {
      if (
        client.readyState === WebSocket.OPEN &&
        (allowQueued || client.bufferedAmount === 0)
      ) {
        client.send(payload);
      }
    }
  }

  public stop(): void {
    if (this.unsubscribeTelemetry) {
      this.unsubscribeTelemetry();
      this.unsubscribeTelemetry = null;
    }
    if (this.unsubscribeMedia) {
      this.unsubscribeMedia();
      this.unsubscribeMedia = null;
    }

    if (this.wss) {
      for (const client of this.wss.clients) {
        client.terminate();
      }
      this.wss.close();
      this.wss = null;
    }
  }
}
