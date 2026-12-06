import dgram, { type Socket as UdpSocket } from 'dgram';
import { EventEmitter } from 'events';
import net, { type Socket as TcpSocket } from 'net';
import type protobuf from 'protobufjs';
import { getZwiftProtoRoot } from './protoLoader';
import {
  type RawWorldPlayerState,
  type ZwiftAuth,
  type ZwiftRelaySessionConfig,
} from './ZwiftAuth';
import { RelayChannelCrypto } from './ZwiftCrypto';

const ZWIFT_WORLD_EPOCH_MS = 1414016074400;
const ZWIFT_REALM = 1;
const CADENCE_MAX_UHZ = (240 * 1_000_000) / 60;
const WATCHDOG_INTERVAL_MS = 3_000;
const UDP_SILENCE_TIMEOUT_MS = 10_000;
const UDP_INITIAL_SILENCE_TIMEOUT_MS = 15_000;
const RECONNECT_BACKOFF_MS = [2_000, 5_000, 10_000] as const;

export interface ParsedRiderState {
  athleteId: number;
  worldTime: number;
  power: number;
  heartRate: number;
  cadenceRpm: number;
  speedKmh: number;
  draftWatts: number;
  distanceMeters: number;
  climbingMeters: number;
  elapsedTimeSec: number;
  roadTime: number;
  roadCompletion: number;
  roadId: number;
  routeId: number;
  reverse: boolean;
  isNinja: boolean;
  justWatching: boolean;
  x: number;
  y: number;
  altitudeZ: number;
  headingMicrorads: number;
  courseId: number;
  eventSubgroupId: number;
  eventDistance: number;
  timeGap: number;
  portal: boolean;
}

export interface WorldTelemetryBatch {
  worldTime: number;
  riderStates: ParsedRiderState[];
  /** Écart au leader en millisecondes par athleteId lorsque fourni dans un événement */
  eventGapToLeaderMs: Map<number, number>;
}

interface NormalizedUdpServer {
  host: string;
  securePort: number;
  xBound: number;
  yBound: number;
  xBoundMin: number;
  yBoundMin: number;
  hasMinBounds: boolean;
}

interface NormalizedUdpPool {
  realm: number;
  courseId: number;
  useFirstInBounds: boolean;
  servers: NormalizedUdpServer[];
}

interface RawUdpPool {
  realm?: number;
  courseId?: number;
  useFirstInBounds?: boolean;
  servers?: Array<{
    host?: string;
    securePort?: number;
    xBound?: number;
    yBound?: number;
    xBoundMin?: number;
    yBoundMin?: number;
  }>;
}

interface RawServerToClient {
  realm?: number;
  athleteId?: number;
  worldTime?: number;
  seqno?: number;
  ackSeqno?: number;
  playerStates?: RawWorldPlayerState[];
  blockPlayerStates?: RawWorldPlayerState[];
  eventPositions?: {
    watchingAthleteId?: number;
    watchingTimeGapToLeader?: number;
    players1?: Array<{ athleteId?: number; timeGapToLeader?: number }>;
    players2?: Array<{ athleteId?: number; timeGapToLeader?: number }>;
    players3?: Array<{ athleteId?: number; timeGapToLeader?: number }>;
    players4?: Array<{ athleteId?: number; timeGapToLeader?: number }>;
    players10?: Array<{ athleteId?: number; timeGapToLeader?: number }>;
  };
  udpConfigVOD?: {
    pools?: RawUdpPool[];
    portalPools?: RawUdpPool[];
  };
}

class SessionNotReadyError extends Error {
  constructor() {
    super('Zwift Relay Session Not Ready');
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toSafeNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : fallback;
  }
  if (
    val !== null &&
    typeof val === 'object' &&
    typeof (val as { toNumber?: () => number }).toNumber === 'function'
  ) {
    const n = (val as { toNumber: () => number }).toNumber();
    return Number.isFinite(n) ? n : fallback;
  }
  const coerced = Number(val);
  return Number.isFinite(coerced) ? coerced : fallback;
}

export function parseRawPlayerState(raw: RawWorldPlayerState): ParsedRiderState {
  const flags1 = toSafeNumber(raw.flags1, 0) >>> 0;
  const flags2 = toSafeNumber(raw.flags2, 0) >>> 0;

  // bit 2 de flags1 = sens normal (forward) ; inversé = reverse
  const reverse = !(flags1 & 0b100);
  const powerUpBits = flags2 & 0x0f;
  const isNinja = powerUpBits === 6; // POWERUP_TYPE.NINJA = 6
  const roadId = (flags2 >>> 8) & 0xffff;

  const roadTime = toSafeNumber(raw.roadTime, 0);
  const roadCompletion = reverse ? 1_005_000 - roadTime : roadTime - 5_000;

  const cadenceUHz = toSafeNumber(raw.cadenceUHz, 0);
  const cadenceRpm =
    cadenceUHz > 0 && cadenceUHz < CADENCE_MAX_UHZ
      ? Math.round(cadenceUHz * 6e-5)
      : 0;

  const speedKmh = Math.max(0, toSafeNumber(raw.speed, 0) / 1_000_000);

  return {
    athleteId: toSafeNumber(raw.athleteId, 0),
    worldTime: toSafeNumber(raw.worldTime, 0),
    power: Math.max(0, Math.round(toSafeNumber(raw.power, 0))),
    heartRate: Math.max(0, Math.round(toSafeNumber(raw.heartrate, 0))),
    cadenceRpm,
    speedKmh,
    draftWatts: Math.max(0, Math.round(toSafeNumber(raw.draft, 0))),
    distanceMeters: toSafeNumber(raw.distance, 0),
    climbingMeters: Math.max(0, toSafeNumber(raw.climbing, 0)),
    elapsedTimeSec: Math.max(0, Math.round(toSafeNumber(raw.time, 0))),
    roadTime,
    roadCompletion,
    roadId,
    routeId: toSafeNumber(raw.routeId, 0) >>> 0,
    reverse,
    isNinja,
    justWatching: Boolean(raw.justWatching),
    x: toSafeNumber(raw.x, 0),
    y: toSafeNumber(raw.y, 0),
    altitudeZ: toSafeNumber(raw.z, 0),
    headingMicrorads: toSafeNumber(raw.heading, 0),
    courseId: toSafeNumber(raw.courseId, 0),
    eventSubgroupId: toSafeNumber(raw.eventSubgroupId, 0),
    eventDistance: toSafeNumber(raw.eventDistance, 0),
    timeGap: toSafeNumber(raw.timeGap, 0),
    portal: Boolean(raw.portal),
  };
}

export class ZwiftUdpClient extends EventEmitter {
  private static tcpConnCounter = 1;
  private static udpConnCounter = 1;

  private readonly auth: ZwiftAuth;
  private readonly clientToServerType: protobuf.Type;
  private readonly serverToClientType: protobuf.Type;

  private running = false;
  private pipelineGeneration = 0;
  private reconnecting = false;
  private reconnectAttempts = 0;
  private attachingUdp = false;
  private targetRiderId = 0;
  private relaySession: ZwiftRelaySessionConfig | null = null;
  private clockOffsetMs = 0;

  // Canal de contrôle TCP (port 3025)
  private tcpSocket: TcpSocket | null = null;
  private tcpCrypto: RelayChannelCrypto | null = null;
  private tcpSendSeqno = 1;
  private tcpPendingBuf: Buffer | null = null;

  // Canal de télémétrie UDP (port 3024)
  private udpSocket: UdpSocket | null = null;
  private udpCrypto: RelayChannelCrypto | null = null;
  private udpSendSeqno = 1;
  private activeUdpServerKey: string | null = null;
  private activeUdpServerLabel: string | null = null;
  private currentCourseId: number | null = null;
  private lastWatchedRiderState: ParsedRiderState | null = null;
  private udpAttachedAt = 0;
  private lastPlayerUpdateAt = 0;
  private lastPacketAt = 0;

  // Pools de serveurs UDP reçus du canal de contrôle
  private udpPools = new Map<string, NormalizedUdpPool>();
  private udpPortalPools = new Map<string, NormalizedUdpPool>();

  // Timers cycliques
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private riderPollTimer: NodeJS.Timeout | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private statsLogTimer: NodeJS.Timeout | null = null;
  private renewTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  // Compteur de diagnostic (paquets PlayerState UDP reçus pour le joueur principal sur 5s)
  private targetRiderUdpUpdatesInWindow = 0;

  constructor(auth: ZwiftAuth) {
    super();
    this.auth = auth;

    const protoRoot = getZwiftProtoRoot();
    this.clientToServerType = protoRoot.lookupType('zwift.ClientToServer');
    this.serverToClientType = protoRoot.lookupType('zwift.ServerToClient');
  }

  private worldNow(): number {
    return Math.round(Date.now() + this.clockOffsetMs - ZWIFT_WORLD_EPOCH_MS);
  }

  public getActiveUdpServerLabel(): string | null {
    return this.activeUdpServerLabel;
  }

  public async start(targetRiderId: number): Promise<void> {
    this.stop();
    this.running = true;
    this.reconnectAttempts = 0;
    this.targetRiderId = targetRiderId;
    await this.connectPipeline(false);
  }

  public stop(): void {
    this.running = false;
    this.pipelineGeneration += 1;
    this.reconnecting = false;
    this.reconnectAttempts = 0;
    this.attachingUdp = false;
    this.clearTimers();
    this.closeUdpChannel();
    this.closeTcpChannel();
    this.relaySession = null;
    this.currentCourseId = null;
    this.lastWatchedRiderState = null;
    this.udpPools.clear();
    this.udpPortalPools.clear();
  }

  private clearTimers(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.riderPollTimer) {
      clearInterval(this.riderPollTimer);
      this.riderPollTimer = null;
    }
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.statsLogTimer) {
      clearInterval(this.statsLogTimer);
      this.statsLogTimer = null;
    }
    this.targetRiderUdpUpdatesInWindow = 0;
    if (this.renewTimer) {
      clearTimeout(this.renewTimer);
      this.renewTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private getNextReconnectDelayMs(): number {
    const idx = Math.min(this.reconnectAttempts, RECONNECT_BACKOFF_MS.length - 1);
    const delay = RECONNECT_BACKOFF_MS[idx];
    this.reconnectAttempts += 1;
    return delay;
  }

  private schedulePipelineReconnect(options?: {
    delayMs?: number;
    forceTokenRefresh?: boolean;
  }): void {
    if (!this.running || this.reconnecting) {
      return;
    }
    this.reconnecting = true;
    this.pipelineGeneration += 1;
    this.attachingUdp = false;
    this.clearTimers();
    this.closeUdpChannel();
    this.closeTcpChannel();
    this.relaySession = null;
    this.udpPools.clear();
    this.udpPortalPools.clear();

    const delayMs = options?.delayMs ?? this.getNextReconnectDelayMs();
    const forceTokenRefresh = options?.forceTokenRefresh ?? true;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnecting = false;
      if (this.running) {
        void this.connectPipeline(forceTokenRefresh);
      }
    }, delayMs);
  }

  private checkUdpSilenceWatchdog(): void {
    if (!this.running || this.reconnecting || this.attachingUdp) {
      return;
    }
    if (this.udpSocket === null || this.udpAttachedAt === 0) {
      return;
    }

    const now = Date.now();
    const hasReceivedPlayerUpdate = this.lastPlayerUpdateAt > 0;
    const silenceMs = hasReceivedPlayerUpdate
      ? now - this.lastPlayerUpdateAt
      : now - this.udpAttachedAt;
    const thresholdMs = hasReceivedPlayerUpdate
      ? UDP_SILENCE_TIMEOUT_MS
      : UDP_INITIAL_SILENCE_TIMEOUT_MS;

    if (silenceMs > thresholdMs) {
      const lastPktInfo =
        this.lastPacketAt > 0
          ? `${Math.round((now - this.lastPacketAt) / 1000)}s`
          : 'jamais';
      console.warn(
        `[UDP] Silence détecté (>10s) — renouvellement de la session relais et reconnexion... (dernier paquet serveur: ${lastPktInfo})`
      );
      this.schedulePipelineReconnect({ forceTokenRefresh: true });
    }
  }

  private async connectPipeline(forceTokenRefresh = false): Promise<void> {
    if (!this.running) {
      return;
    }

    const gen = ++this.pipelineGeneration;
    this.clearTimers();
    this.closeUdpChannel();
    this.closeTcpChannel();
    this.relaySession = null;

    try {
      this.emit('state-change', 'connecting_udp');

      const localBefore = Date.now();
      const session = await this.auth.createMonitorRelaySession({
        forceTokenRefresh,
      });
      const localAfter = Date.now();
      if (!this.running || gen !== this.pipelineGeneration) return;

      this.relaySession = session;

      // Correction grossière d'horloge (indispensable si l'horloge Windows locale est décalée)
      const localMid = (localBefore + localAfter) / 2;
      this.clockOffsetMs = session.serverTimeMs - localMid;

      await this.establishTcpControlChannel(session, gen);
      if (!this.running || gen !== this.pipelineGeneration) return;

      this.scheduleSessionRenew(session);

      // Démarre la surveillance de présence du coureur principal et l'attachement UDP
      await this.checkTargetRiderAndAttachUdp(gen);
      if (!this.running || gen !== this.pipelineGeneration) return;

      // Nettoie par sécurité avant de recréer les intervalles cycliques (zéro timer zombie)
      this.clearTimers();
      this.scheduleSessionRenew(session);

      this.riderPollTimer = setInterval(() => {
        if (this.running && gen === this.pipelineGeneration) {
          void this.checkTargetRiderAndAttachUdp(gen);
        }
      }, 5000);

      this.heartbeatTimer = setInterval(() => {
        if (this.running && gen === this.pipelineGeneration) {
          this.sendUdpSpectatorHeartbeat();
        }
      }, 1000);

      this.watchdogTimer = setInterval(() => {
        if (this.running && gen === this.pipelineGeneration) {
          this.checkUdpSilenceWatchdog();
        }
      }, WATCHDOG_INTERVAL_MS);

      this.targetRiderUdpUpdatesInWindow = 0;
      this.statsLogTimer = setInterval(() => {
        if (this.running && gen === this.pipelineGeneration && this.udpSocket !== null) {
          const count = this.targetRiderUdpUpdatesInWindow;
          this.targetRiderUdpUpdatesInWindow = 0;
          console.info(`[UDP] ${count} updates joueur reçues en 5s`);
        }
      }, 5000);
    } catch (err) {
      if (!this.running || gen !== this.pipelineGeneration) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Erreur lors de la connexion aux serveurs relais/UDP Zwift.';

      const isPermanentAuthError =
        msg.includes('a expiré') ||
        msg.includes('Aucun refresh_token') ||
        msg.includes('même riderId');

      if (isPermanentAuthError) {
        this.emit('error', new Error(msg));
        return;
      }

      const nextDelay = this.getNextReconnectDelayMs();
      console.warn(
        `[UDP] Échec de connexion relais (${msg}) — nouvelle tentative dans ${nextDelay / 1000}s...`
      );
      this.schedulePipelineReconnect({
        delayMs: nextDelay,
        forceTokenRefresh: true,
      });
    }
  }

  private scheduleSessionRenew(session: ZwiftRelaySessionConfig): void {
    if (this.renewTimer) {
      clearTimeout(this.renewTimer);
    }
    const delayMs = Math.max(60_000, Math.floor((session.expiresAtMs - Date.now()) * 0.8));
    this.renewTimer = setTimeout(() => {
      if (!this.running || !this.relaySession) return;
      void this.auth
        .renewMonitorRelaySession(this.relaySession.relaySessionId, this.relaySession.aesKey)
        .then((nextExpiresAt) => {
          if (this.running && this.relaySession) {
            this.relaySession.expiresAtMs = nextExpiresAt;
            this.scheduleSessionRenew(this.relaySession);
          }
        })
        .catch(() => {
          this.schedulePipelineReconnect({ forceTokenRefresh: true });
        });
    }, delayMs);
  }

  private async establishTcpControlChannel(
    session: ZwiftRelaySessionConfig,
    gen: number
  ): Promise<void> {
    const server =
      session.tcpServers.find(
        (s) => (!s.realm || s.realm === ZWIFT_REALM) && !s.courseId
      ) ?? session.tcpServers[0];

    const host = server.host;
    const port = server.securePort || 3025;

    for (let attempt = 1; attempt <= 5; attempt++) {
      if (!this.running || gen !== this.pipelineGeneration) return;
      await sleep(Math.round(120 * Math.pow(attempt, 1.4)));
      if (!this.running || gen !== this.pipelineGeneration) return;

      try {
        await this.trySingleTcpHandshake(host, port, session, gen);
        return;
      } catch (err) {
        this.closeTcpChannel();
        if (attempt < 5 && err instanceof SessionNotReadyError) {
          continue;
        }
        if (attempt === 5) {
          throw err;
        }
      }
    }
  }

  private trySingleTcpHandshake(
    host: string,
    port: number,
    session: ZwiftRelaySessionConfig,
    gen: number
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const connId = ZwiftUdpClient.tcpConnCounter++ & 0xffff;
      const channelCrypto = new RelayChannelCrypto({
        protocol: 'tcp',
        connId,
        relayId: session.relaySessionId,
        aesKey: session.aesKey,
      });

      this.tcpCrypto = channelCrypto;
      this.tcpSendSeqno = 1;
      this.tcpPendingBuf = null;

      let settled = false;
      let receivedAnyPacket = false;

      const sock = new net.Socket();
      this.tcpSocket = sock;
      sock.setNoDelay(true);
      sock.setKeepAlive(true, 15_000);

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error(`Délai dépassé lors de la connexion au relais TCP ${host}:${port}.`));
        }
      }, 10_000);

      const finishResolve = (): void => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve();
        }
      };

      const finishReject = (err: Error): void => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(err);
        }
      };

      sock.on('data', (chunk: Buffer) => {
        try {
          const packets = this.consumeTcpData(chunk, channelCrypto);
          for (const pkt of packets) {
            receivedAnyPacket = true;
            this.processServerToClientPacket(pkt, 'tcp');
            if (pkt.udpConfigVOD) {
              finishResolve();
            }
          }
        } catch (err) {
          finishReject(err instanceof Error ? err : new Error('Erreur décodage relais TCP'));
        }
      });

      sock.on('error', (err: Error) => {
        if (!settled) {
          finishReject(err);
        } else if (this.running && gen === this.pipelineGeneration) {
          this.schedulePipelineReconnect({ forceTokenRefresh: false });
        }
      });

      sock.on('close', () => {
        if (!settled) {
          finishReject(
            receivedAnyPacket
              ? new Error('Connexion relais TCP interrompue pendant le handshake.')
              : new SessionNotReadyError()
          );
        } else if (this.running && gen === this.pipelineGeneration) {
          this.schedulePipelineReconnect({ forceTokenRefresh: false });
        }
      });

      sock.connect(port, host, () => {
        try {
          const wire = this.encodeTcpPacket(
            {
              athleteId: session.monitorRiderId,
              worldTime: 0,
              largestWorldAttributeTimestamp: 0,
            },
            channelCrypto,
            true
          );
          sock.write(wire);
        } catch (err) {
          finishReject(err instanceof Error ? err : new Error('Échec envoi hello TCP'));
        }
      });
    });
  }

  private encodeTcpPacket(
    props: Record<string, unknown>,
    cryptoCtx: RelayChannelCrypto,
    hello: boolean
  ): Buffer {
    const msg = this.clientToServerType.fromObject({
      ...props,
      seqno: this.tcpSendSeqno++,
    });
    const pbBytes = Buffer.from(this.clientToServerType.encode(msg).finish());
    const header = cryptoCtx.encodeHeader({ hello });
    const prefix = Buffer.from([2, hello ? 0 : 1]);
    const cipher = cryptoCtx.encrypt(header, Buffer.concat([prefix, pbBytes]));
    const sizePrefix = Buffer.allocUnsafe(2);
    sizePrefix.writeUInt16BE(header.byteLength + cipher.byteLength, 0);
    return Buffer.concat([sizePrefix, header, cipher]);
  }

  private consumeTcpData(chunk: Buffer, cryptoCtx: RelayChannelCrypto): RawServerToClient[] {
    let buf: Buffer = this.tcpPendingBuf
      ? Buffer.concat([this.tcpPendingBuf, chunk])
      : chunk;
    const results: RawServerToClient[] = [];

    while (buf.byteLength >= 2) {
      const frameLen = buf.readUInt16BE(0);
      if (buf.byteLength < 2 + frameLen) {
        break;
      }
      const encryptedFrame = buf.subarray(2, 2 + frameLen);
      buf = buf.subarray(2 + frameLen);

      const plain = cryptoCtx.decrypt(encryptedFrame);
      const decoded = this.serverToClientType.decode(plain);
      const obj = this.serverToClientType.toObject(decoded, {
        longs: Number,
        defaults: false,
      }) as RawServerToClient;
      results.push(obj);
    }

    this.tcpPendingBuf = buf.byteLength > 0 ? buf : null;
    return results;
  }

  private closeTcpChannel(): void {
    this.tcpPendingBuf = null;
    this.tcpCrypto = null;
    if (this.tcpSocket) {
      const s = this.tcpSocket;
      this.tcpSocket = null;
      s.removeAllListeners();
      s.destroy();
    }
  }

  private closeUdpChannel(): void {
    this.udpCrypto = null;
    this.activeUdpServerKey = null;
    this.activeUdpServerLabel = null;
    this.udpAttachedAt = 0;
    this.lastPlayerUpdateAt = 0;
    this.lastPacketAt = 0;
    this.targetRiderUdpUpdatesInWindow = 0;
    if (this.udpSocket) {
      const s = this.udpSocket;
      this.udpSocket = null;
      s.removeAllListeners();
      try {
        s.close();
      } catch {
        // Ignoré si déjà fermé
      }
    }
  }

  private async checkTargetRiderAndAttachUdp(
    gen: number = this.pipelineGeneration
  ): Promise<void> {
    if (!this.running || !this.relaySession || gen !== this.pipelineGeneration) {
      return;
    }

    const now = Date.now();
    const recentlyUpdatedByUdp =
      this.udpSocket !== null &&
      this.lastPlayerUpdateAt > 0 &&
      now - this.lastPlayerUpdateAt < UDP_SILENCE_TIMEOUT_MS;

    if (recentlyUpdatedByUdp) {
      return;
    }

    const rawState = await this.auth.fetchWorldPlayerState(this.targetRiderId);
    if (!this.running || !this.relaySession || gen !== this.pipelineGeneration) {
      return;
    }

    if (!rawState || !rawState.courseId) {
      // Le coureur principal ne roule pas encore dans un monde Zwift
      this.closeUdpChannel();
      this.currentCourseId = null;
      this.lastWatchedRiderState = null;
      this.emit('state-change', 'waiting_for_rider');
      return;
    }

    const parsedState = parseRawPlayerState(rawState);
    this.lastWatchedRiderState = parsedState;

    // Diffuse immédiatement le premier état API avant même le flux UDP 1 Hz+
    this.emit('world-packet', {
      worldTime: parsedState.worldTime,
      riderStates: [parsedState],
      eventGapToLeaderMs: new Map<number, number>(),
    } satisfies WorldTelemetryBatch);

    const bestServer = this.findBestUdpServer(parsedState);
    const bestServerKey = bestServer
      ? `${bestServer.host}:${bestServer.securePort}`
      : null;

    if (
      this.udpSocket === null ||
      this.currentCourseId !== parsedState.courseId ||
      (bestServerKey !== null && bestServerKey !== this.activeUdpServerKey)
    ) {
      this.currentCourseId = parsedState.courseId;
      await this.attachUdpToRiderWorld(parsedState, gen);
    }
  }

  private findBestUdpServer(state: ParsedRiderState): NormalizedUdpServer | null {
    const pool = state.portal
      ? this.udpPortalPools.get(`${ZWIFT_REALM}-${state.roadId}`) ??
        this.udpPortalPools.get('0-0')
      : this.udpPools.get(`${ZWIFT_REALM}-${state.courseId}`) ??
        this.udpPools.get('0-0');

    if (!pool || pool.servers.length === 0) {
      return null;
    }

    if (pool.servers.length === 1) {
      return pool.servers[0];
    }

    if (pool.useFirstInBounds) {
      for (const srv of pool.servers) {
        const inMin =
          !srv.hasMinBounds || (state.x >= srv.xBoundMin && state.y >= srv.yBoundMin);
        if (inMin && state.x <= srv.xBound && state.y <= srv.yBound) {
          return srv;
        }
      }
      return pool.servers[pool.servers.length - 1];
    }

    // Recherche d'abord un shard contenant explicitement (x, y)
    for (const srv of pool.servers) {
      if (
        srv.hasMinBounds &&
        state.x >= srv.xBoundMin &&
        state.x <= srv.xBound &&
        state.y >= srv.yBoundMin &&
        state.y <= srv.yBound
      ) {
        return srv;
      }
    }

    let bestServer = pool.servers[0];
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (const srv of pool.servers) {
      const centerX = srv.hasMinBounds ? (srv.xBoundMin + srv.xBound) / 2 : srv.xBound;
      const centerY = srv.hasMinBounds ? (srv.yBoundMin + srv.yBound) / 2 : srv.yBound;
      const dx = centerX - state.x;
      const dy = centerY - state.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestServer = srv;
      }
    }
    return bestServer;
  }

  private async attachUdpToRiderWorld(
    riderState: ParsedRiderState,
    gen: number = this.pipelineGeneration
  ): Promise<void> {
    if (
      !this.running ||
      !this.relaySession ||
      gen !== this.pipelineGeneration ||
      this.attachingUdp
    ) {
      return;
    }

    const targetServer = this.findBestUdpServer(riderState);
    if (!targetServer) {
      return;
    }

    this.attachingUdp = true;
    try {
      this.closeUdpChannel();
      this.emit('state-change', 'connecting_udp');

      const session = this.relaySession;
      const connId = ZwiftUdpClient.udpConnCounter++ & 0xffff;
      const cryptoCtx = new RelayChannelCrypto({
        protocol: 'udp',
        connId,
        relayId: session.relaySessionId,
        aesKey: session.aesKey,
      });

      const sock = dgram.createSocket('udp4');
      this.udpSocket = sock;
      this.udpCrypto = cryptoCtx;
      this.udpSendSeqno = 1;

      await new Promise<void>((resolve, reject) => {
        const onErr = (err: Error): void => {
          sock.off('connect', onConnect);
          reject(err);
        };
        const onConnect = (): void => {
          sock.off('error', onErr);
          resolve();
        };
        sock.once('error', onErr);
        sock.once('connect', onConnect);
        sock.connect(targetServer.securePort, targetServer.host);
      });

      if (!this.running || gen !== this.pipelineGeneration || this.udpSocket !== sock) {
        try {
          sock.close();
        } catch {
          // Déjà fermé
        }
        return;
      }

      // Synchronisation SNTP de worldTime + ouverture de flux UDP
      const sentTimestamps = new Map<number, number>();
      let handshakeResolved = false;
      let ackSamples = 0;

      let resolveHandshake: (() => void) | null = null;
      const handshakePromise = new Promise<void>((resolve) => {
        resolveHandshake = resolve;
      });

      sock.on('message', (datagram: Buffer) => {
        if (this.udpSocket !== sock || gen !== this.pipelineGeneration) {
          return;
        }
        try {
          const plain = cryptoCtx.decrypt(datagram);
          const decoded = this.serverToClientType.decode(plain);
          const pkt = this.serverToClientType.toObject(decoded, {
            longs: Number,
            defaults: false,
          }) as RawServerToClient;

          this.lastPacketAt = Date.now();

          if (pkt.ackSeqno && sentTimestamps.has(pkt.ackSeqno) && pkt.worldTime) {
            const sentWorld = sentTimestamps.get(pkt.ackSeqno)!;
            sentTimestamps.delete(pkt.ackSeqno);
            const localWorld = this.worldNow();
            const rttHalf = Math.max(0, (localWorld - sentWorld) / 2);
            const serverWorldPlusLatency = pkt.worldTime + rttHalf;
            const delta = serverWorldPlusLatency - localWorld;
            if (Math.abs(delta) > 15 && Math.abs(delta) < 600_000) {
              this.clockOffsetMs += delta * 0.5;
            }
            ackSamples += 1;
            if (!handshakeResolved && ackSamples >= 2) {
              handshakeResolved = true;
              resolveHandshake?.();
            }
          } else if (!handshakeResolved && pkt.worldTime) {
            handshakeResolved = true;
            resolveHandshake?.();
          }

          this.processServerToClientPacket(pkt, 'udp');
        } catch {
          // Ignore un datagramme UDP isolé altéré sur le réseau
        }
      });

      sock.on('error', () => {
        if (this.udpSocket === sock && gen === this.pipelineGeneration) {
          this.schedulePipelineReconnect({ forceTokenRefresh: false });
        }
      });

      // Envoie quelques datagrammes hello espacés jusqu'à réception d'un acquittement serveur
      for (
        let i = 0;
        i < 12 &&
        !handshakeResolved &&
        this.running &&
        gen === this.pipelineGeneration &&
        this.udpSocket === sock;
        i++
      ) {
        const seq = this.udpSendSeqno;
        sentTimestamps.set(seq, this.worldNow());
        this.sendUdpPacket(
          {
            athleteId: session.monitorRiderId,
            realm: ZWIFT_REALM,
            worldTime: 0,
          },
          true
        );
        await Promise.race([handshakePromise, sleep(150)]);
      }

      if (!this.running || gen !== this.pipelineGeneration || this.udpSocket !== sock) {
        return;
      }

      this.activeUdpServerKey = `${targetServer.host}:${targetServer.securePort}`;
      this.activeUdpServerLabel = `${targetServer.host}:${targetServer.securePort} · Monde #${riderState.courseId}`;
      this.udpAttachedAt = Date.now();
      this.sendUdpSpectatorHeartbeat();
      this.emit('state-change', 'connected');
      console.info(`[UDP] Connecté au serveur ${this.activeUdpServerLabel}`);
    } catch (err) {
      if (this.running && gen === this.pipelineGeneration) {
        const msg = err instanceof Error ? err.message : 'Erreur socket UDP';
        console.warn(`[UDP] Échec d'attachement UDP (${msg}) — reconnexion...`);
        this.schedulePipelineReconnect({ forceTokenRefresh: true });
      }
    } finally {
      this.attachingUdp = false;
    }
  }

  private sendUdpPacket(props: Record<string, unknown>, hello: boolean): void {
    if (!this.udpSocket || !this.udpCrypto) {
      return;
    }
    const msg = this.clientToServerType.fromObject({
      ...props,
      seqno: this.udpSendSeqno++,
    });
    const pbBytes = Buffer.from(this.clientToServerType.encode(msg).finish());
    const header = this.udpCrypto.encodeHeader({ hello, forceSeq: true });
    const plain = Buffer.concat([Buffer.from([1]), pbBytes]);
    const cipher = this.udpCrypto.encrypt(header, plain);
    try {
      this.udpSocket.send(Buffer.concat([header, cipher]));
    } catch {
      // Ignoré en cas de fermeture concurrente
    }
  }

  private sendUdpSpectatorHeartbeat(): void {
    if (
      !this.udpSocket ||
      !this.udpCrypto ||
      !this.relaySession ||
      !this.currentCourseId ||
      this.targetRiderId <= 0
    ) {
      return;
    }

    const worldTime = this.worldNow();
    const watched = this.lastWatchedRiderState;

    this.sendUdpPacket(
      {
        athleteId: this.relaySession.monitorRiderId,
        realm: ZWIFT_REALM,
        worldTime,
        state: {
          athleteId: this.relaySession.monitorRiderId,
          worldTime,
          justWatching: true,
          watchingAthleteId: this.targetRiderId,
          courseId: this.currentCourseId,
          eventSubgroupId: watched?.eventSubgroupId || 0,
          portal: watched?.portal || undefined,
          x: 0,
          y: 0,
          z: 0,
        },
      },
      false
    );
  }

  private updateUdpPools(vod: NonNullable<RawServerToClient['udpConfigVOD']>): void {
    const normalizePool = (raw: RawUdpPool): NormalizedUdpPool => ({
      realm: Number(raw.realm || 0),
      courseId: Number(raw.courseId || 0),
      useFirstInBounds: Boolean(raw.useFirstInBounds),
      servers: (raw.servers ?? [])
        .filter((s) => Boolean(s.host))
        .map((s) => {
          const hasMinBounds =
            s.xBoundMin !== undefined && s.yBoundMin !== undefined;
          return {
            host: String(s.host),
            securePort: Number(s.securePort || 3024),
            xBound: Number(s.xBound ?? 0),
            yBound: Number(s.yBound ?? 0),
            xBoundMin: hasMinBounds ? Number(s.xBoundMin) : Number.NEGATIVE_INFINITY,
            yBoundMin: hasMinBounds ? Number(s.yBoundMin) : Number.NEGATIVE_INFINITY,
            hasMinBounds,
          };
        }),
    });

    if (Array.isArray(vod.pools) && vod.pools.length > 0) {
      this.udpPools.clear();
      for (const p of vod.pools) {
        const norm = normalizePool(p);
        this.udpPools.set(`${norm.realm}-${norm.courseId}`, norm);
      }
    }

    if (Array.isArray(vod.portalPools) && vod.portalPools.length > 0) {
      this.udpPortalPools.clear();
      for (const p of vod.portalPools) {
        const norm = normalizePool(p);
        this.udpPortalPools.set(`${norm.realm}-${norm.courseId}`, norm);
      }
    }

    // Bascule automatiquement sur le nouveau shard si udpConfigVOD a réassigné le serveur du joueur
    if (this.running && this.udpSocket !== null && this.lastWatchedRiderState) {
      const best = this.findBestUdpServer(this.lastWatchedRiderState);
      if (best) {
        const bestKey = `${best.host}:${best.securePort}`;
        if (this.activeUdpServerKey && bestKey !== this.activeUdpServerKey) {
          console.info(
            `[UDP] Mise à jour des shards — bascule vers ${bestKey} (Monde #${this.lastWatchedRiderState.courseId})`
          );
          void this.attachUdpToRiderWorld(this.lastWatchedRiderState, this.pipelineGeneration);
        }
      }
    }
  }

  private processServerToClientPacket(
    pkt: RawServerToClient,
    source: 'tcp' | 'udp' = 'udp'
  ): void {
    if (pkt.udpConfigVOD) {
      this.updateUdpPools(pkt.udpConfigVOD);
    }

    const combinedRawStates: RawWorldPlayerState[] = [];
    if (Array.isArray(pkt.playerStates)) {
      combinedRawStates.push(...pkt.playerStates);
    }
    if (Array.isArray(pkt.blockPlayerStates)) {
      combinedRawStates.push(...pkt.blockPlayerStates);
    }

    const eventGapToLeaderMs = new Map<number, number>();
    if (pkt.eventPositions) {
      const ep = pkt.eventPositions;
      if (ep.watchingAthleteId && ep.watchingTimeGapToLeader !== undefined) {
        eventGapToLeaderMs.set(ep.watchingAthleteId, ep.watchingTimeGapToLeader);
      }
      const lists = [
        ep.players1,
        ep.players2,
        ep.players3,
        ep.players4,
        ep.players10,
      ];
      for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (item.athleteId && item.timeGapToLeader !== undefined) {
            eventGapToLeaderMs.set(item.athleteId, item.timeGapToLeader);
          }
        }
      }
    }

    if (combinedRawStates.length === 0 && eventGapToLeaderMs.size === 0) {
      return;
    }

    const parsedStates: ParsedRiderState[] = [];
    const monitorId = this.relaySession?.monitorRiderId ?? -1;

    for (const raw of combinedRawStates) {
      const ps = parseRawPlayerState(raw);
      if (!ps.athleteId || ps.athleteId === monitorId) {
        continue;
      }

      if (ps.athleteId === this.targetRiderId) {
        if (source === 'udp') {
          this.targetRiderUdpUpdatesInWindow += 1;
          this.lastPlayerUpdateAt = Date.now();
          this.reconnectAttempts = 0;
        }
        if (
          !this.lastWatchedRiderState ||
          ps.worldTime >= this.lastWatchedRiderState.worldTime
        ) {
          const previousCourse = this.currentCourseId;
          const previousPortal = Boolean(this.lastWatchedRiderState?.portal);
          this.lastWatchedRiderState = ps;

          const courseChanged =
            Boolean(ps.courseId) &&
            previousCourse !== null &&
            ps.courseId !== previousCourse;
          const portalChanged = Boolean(ps.portal) !== previousPortal;
          const bestServer = this.findBestUdpServer(ps);
          const bestServerKey = bestServer
            ? `${bestServer.host}:${bestServer.securePort}`
            : null;
          const shardChanged =
            bestServerKey !== null &&
            this.activeUdpServerKey !== null &&
            bestServerKey !== this.activeUdpServerKey;

          if (courseChanged || portalChanged || shardChanged) {
            if (ps.courseId) {
              this.currentCourseId = ps.courseId;
            }
            console.info(
              `[UDP] Changement de ${courseChanged ? 'monde' : portalChanged ? 'portail' : 'shard'} détecté — bascule vers ${bestServerKey ?? 'nouveau serveur'}`
            );
            void this.attachUdpToRiderWorld(ps, this.pipelineGeneration);
          }
        }
        parsedStates.push(ps);
      } else if (!ps.isNinja && !ps.justWatching) {
        parsedStates.push(ps);
      }
    }

    if (parsedStates.length > 0 || eventGapToLeaderMs.size > 0) {
      this.emit('world-packet', {
        worldTime: toSafeNumber(pkt.worldTime, this.worldNow()),
        riderStates: parsedStates,
        eventGapToLeaderMs,
      } satisfies WorldTelemetryBatch);
    }
  }
}
