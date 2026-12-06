import type { SimulatorSettings, TelemetryData } from '../../shared/types';

export type TelemetryListener = (data: TelemetryData) => void;

export interface TelemetryProvider {
  start(): void;
  stop(): void;
  resetSession(): void;
  onTelemetry(listener: TelemetryListener): () => void;
  getLatestTelemetry(): TelemetryData | null;
  updateSettings(settings: Partial<SimulatorSettings>): SimulatorSettings;
  getSettings(): SimulatorSettings;
}
