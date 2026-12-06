import { useEffect, useState } from 'react';
import { WS_URL, type TelemetryData } from '../../shared/types';

export interface UseTelemetryResult {
  telemetry: TelemetryData | null;
  connected: boolean;
}

export function useTelemetry(url: string = WS_URL): UseTelemetryResult {
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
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
          try {
            const parsed = JSON.parse(event.data) as Record<string, unknown>;
            if (parsed && parsed.type === 'media') {
              return;
            }
            setTelemetry(parsed as unknown as TelemetryData);
          } catch (err) {
            console.error('[useTelemetry] Payload JSON invalide:', err);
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

  return { telemetry, connected };
}
