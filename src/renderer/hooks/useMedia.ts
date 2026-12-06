import { useEffect, useState } from 'react';
import { WS_URL, type MediaInfo, type MediaWsMessage } from '../../shared/types';

export interface UseMediaResult {
  media: MediaInfo | null;
  connected: boolean;
}

export function useMedia(url: string = WS_URL): UseMediaResult {
  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [connected, setConnected] = useState<boolean>(false);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;

    const connect = (): void => {
      if (unmounted) {
        return;
      }

      try {
        ws = new WebSocket(url);

        ws.onopen = () => {
          if (!unmounted) {
            setConnected(true);
          }
        };

        ws.onmessage = (event: MessageEvent<string>) => {
          if (unmounted) {
            return;
          }
          // Filtre rapide avant JSON.parse pour ignorer sans coût les trames télémétrie à 5 Hz
          if (typeof event.data !== 'string' || !event.data.includes('"type":"media"')) {
            return;
          }
          try {
            const parsed = JSON.parse(event.data) as Partial<MediaWsMessage>;
            if (parsed && parsed.type === 'media') {
              setMedia(parsed.data ?? null);
            }
          } catch {
            // Ignore un payload invalide
          }
        };

        ws.onerror = () => {
          ws?.close();
        };

        ws.onclose = () => {
          if (unmounted) {
            return;
          }
          setConnected(false);
          reconnectTimer = window.setTimeout(connect, 1500);
        };
      } catch {
        if (!unmounted) {
          setConnected(false);
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      }
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [url]);

  return { media, connected };
}
