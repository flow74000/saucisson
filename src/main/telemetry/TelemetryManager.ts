import type {
  ManualMainProfileInput,
  MonitorLoginPayload,
  PowerSmoothing,
  SimulatorSettings,
  TelemetryData,
  TelemetrySource,
  ZwiftStatusState,
} from '../../shared/types';
import { MockTelemetryProvider } from './MockTelemetryProvider';
import type { TelemetryListener, TelemetryProvider } from './TelemetryProvider';
import {
  ZwiftTelemetryProvider,
  type ZwiftStatusListener,
} from './ZwiftTelemetryProvider';
import type { ZwiftPersistenceAdapter } from './zwift/ZwiftAuth';

export interface TelemetryManagerOptions {
  initialSource: TelemetrySource;
  initialPowerSmoothing: PowerSmoothing;
  initialSimulatorSettings: SimulatorSettings;
  persistence: ZwiftPersistenceAdapter;
}

export class TelemetryManager implements TelemetryProvider {
  private readonly mockProvider: MockTelemetryProvider;
  private readonly zwiftProvider: ZwiftTelemetryProvider;
  private readonly listeners = new Set<TelemetryListener>();
  private readonly unsubMock: () => void;
  private readonly unsubZwift: () => void;

  private activeSource: TelemetrySource;
  private powerSmoothing: PowerSmoothing;
  private lastForwardedTelemetry: TelemetryData | null = null;
  private started = false;

  constructor(options: TelemetryManagerOptions) {
    this.activeSource = options.initialSource;
    this.powerSmoothing = options.initialPowerSmoothing;
    this.mockProvider = new MockTelemetryProvider(options.initialSimulatorSettings);
    this.zwiftProvider = new ZwiftTelemetryProvider(options.persistence);
    this.mockProvider.setPowerSmoothing(this.powerSmoothing);
    this.zwiftProvider.setPowerSmoothing(this.powerSmoothing);

    this.unsubMock = this.mockProvider.onTelemetry((data) => {
      if (this.activeSource === 'mock') {
        this.forwardTelemetry(data);
      }
    });

    this.unsubZwift = this.zwiftProvider.onTelemetry((data) => {
      if (this.activeSource === 'zwift') {
        this.forwardTelemetry(data);
      }
    });
  }

  private forwardTelemetry(data: TelemetryData): void {
    const stamped: TelemetryData =
      data.powerSmoothing === this.powerSmoothing
        ? data
        : { ...data, powerSmoothing: this.powerSmoothing };
    this.lastForwardedTelemetry = stamped;
    for (const listener of this.listeners) {
      listener(stamped);
    }
  }

  public setPowerSmoothing(smoothing: PowerSmoothing): void {
    this.powerSmoothing = smoothing;
    this.mockProvider.setPowerSmoothing(smoothing);
    this.zwiftProvider.setPowerSmoothing(smoothing);
    // Re-diffuse immédiatement la dernière trame avec le nouveau réglage pour OBS et les widgets
    const latest = this.getLatestTelemetry();
    if (latest) {
      this.forwardTelemetry({ ...latest, powerSmoothing: smoothing });
    }
  }

  public start(): void {
    this.started = true;
    if (this.activeSource === 'mock') {
      this.zwiftProvider.stop();
      this.mockProvider.start();
    } else {
      this.mockProvider.stop();
      this.zwiftProvider.start();
    }
  }

  public stop(): void {
    this.started = false;
    this.mockProvider.stop();
    this.zwiftProvider.stop();
  }

  public resetSession(): void {
    this.mockProvider.resetSession();
    this.zwiftProvider.resetSession();
  }

  public dispose(): void {
    this.stop();
    this.unsubMock();
    this.unsubZwift();
  }

  public getSource(): TelemetrySource {
    return this.activeSource;
  }

  public setSource(source: TelemetrySource): TelemetrySource {
    if (this.activeSource === source) {
      return this.activeSource;
    }

    this.activeSource = source;
    if (this.started) {
      if (source === 'mock') {
        this.zwiftProvider.stop();
        this.mockProvider.start();
      } else {
        this.mockProvider.stop();
        this.zwiftProvider.start();
      }
    }
    return this.activeSource;
  }

  public onTelemetry(listener: TelemetryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onZwiftStatusChange(listener: ZwiftStatusListener): () => void {
    return this.zwiftProvider.onStatusChange(listener);
  }

  public getLatestTelemetry(): TelemetryData | null {
    const raw =
      this.activeSource === 'mock'
        ? this.mockProvider.getLatestTelemetry()
        : this.zwiftProvider.getLatestTelemetry();
    const base = raw ?? this.lastForwardedTelemetry;
    return base ? { ...base, powerSmoothing: this.powerSmoothing } : null;
  }

  public updateSettings(settings: Partial<SimulatorSettings>): SimulatorSettings {
    this.zwiftProvider.updateSettings(settings);
    return this.mockProvider.updateSettings(settings);
  }

  public getSettings(): SimulatorSettings {
    return this.mockProvider.getSettings();
  }

  public getZwiftStatus(): ZwiftStatusState {
    return this.zwiftProvider.getZwiftStatus();
  }

  public async syncMainProfileOnce(
    email: string,
    password: string
  ): Promise<ZwiftStatusState> {
    return this.zwiftProvider.syncMainProfileOnce(email, password);
  }

  public async saveMainProfileManual(
    input: ManualMainProfileInput
  ): Promise<ZwiftStatusState> {
    return this.zwiftProvider.saveMainProfileManual(input);
  }

  public async loginMonitor(payload: MonitorLoginPayload): Promise<ZwiftStatusState> {
    if (this.activeSource !== 'zwift') {
      this.setSource('zwift');
    }
    return this.zwiftProvider.loginMonitor(payload);
  }

  public async reconnectSavedMonitor(): Promise<ZwiftStatusState> {
    if (this.activeSource !== 'zwift') {
      this.setSource('zwift');
    }
    return this.zwiftProvider.reconnectSavedMonitor();
  }

  public async disconnectMonitor(): Promise<ZwiftStatusState> {
    return this.zwiftProvider.disconnectMonitor();
  }

  public async clearMonitorCredentials(): Promise<ZwiftStatusState> {
    return this.zwiftProvider.clearMonitorCredentials();
  }
}
