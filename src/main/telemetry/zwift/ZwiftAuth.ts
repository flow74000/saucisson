import crypto from 'crypto';
import { net, safeStorage } from 'electron';
import type protobuf from 'protobufjs';
import type {
  MainRiderProfile,
  ManualMainProfileInput,
  MonitorLoginPayload,
} from '../../../shared/types';
import { getZwiftProtoRoot } from './protoLoader';

const OAUTH_TOKEN_URL =
  'https://secure.zwift.com/auth/realms/zwift/protocol/openid-connect/token';
const OAUTH_LOGOUT_URL =
  'https://secure.zwift.com/auth/realms/zwift/protocol/openid-connect/logout';
const ZWIFT_API_BASE = 'https://us-or-rly101.zwift.com';
const ZWIFT_CLIENT_ID = 'Zwift_Mobile_Link';

interface OAuthTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  refresh_expires_in?: number;
  error?: string;
  error_description?: string;
}

interface AccountSecret {
  email: string;
  refreshToken: string;
}

interface MonitorPersistedSecretV3 {
  version: 3;
  monitor: AccountSecret;
}

interface LegacyDualPersistedSecretV2 {
  version?: number;
  main?: AccountSecret;
  monitor?: AccountSecret;
}

export interface ZwiftPersistenceAdapter {
  loadMainProfile: () => MainRiderProfile | null;
  saveMainProfile: (profile: MainRiderProfile | null) => void;
  loadEncryptedMonitorAuth: () => string | null;
  saveEncryptedMonitorAuth: (encryptedBase64: string | null) => void;
}

export interface CachedRiderProfile {
  riderId: number;
  displayName: string;
  team: string;
  weightKg: number;
}

export interface CachedEventSubgroupInfo {
  eventSubgroupId: number;
  name: string;
  routeId: number | null;
  distanceInMeters: number | null;
  laps: number | null;
  durationInSeconds: number | null;
}

export interface TcpServerEndpoint {
  host: string;
  port: number;
  securePort: number;
  realm: number;
  courseId: number;
}

export interface ZwiftRelaySessionConfig {
  relaySessionId: number;
  aesKey: Buffer;
  tcpServers: TcpServerEndpoint[];
  serverTimeMs: number;
  expiresAtMs: number;
  monitorRiderId: number;
}

export interface RawWorldPlayerState {
  athleteId?: number;
  worldTime?: number;
  distance?: number;
  roadTime?: number;
  laps?: number;
  speed?: number;
  roadPosition?: number;
  cadenceUHz?: number;
  draft?: number;
  heartrate?: number;
  power?: number;
  heading?: number;
  climbing?: number;
  time?: number;
  flags1?: number;
  flags2?: number;
  justWatching?: boolean;
  x?: number;
  z?: number;
  y?: number;
  watchingAthleteId?: number;
  eventSubgroupId?: number;
  timeGap?: number;
  eventDistance?: number;
  courseId?: number;
  routeId?: number;
  portal?: boolean;
}

interface RawZwiftProfileJson {
  id?: number;
  firstName?: string;
  lastName?: string;
  weight?: number;
  ftp?: number;
}

interface RawEventSubgroupJson {
  id?: number;
  name?: string;
  routeId?: number;
  distanceInMeters?: number;
  laps?: number;
  durationInSeconds?: number;
}

interface RawLoginResponse {
  sessionId?: string;
  relaySessionId?: number;
  expiration?: number;
  session?: {
    time?: number;
    tcpConfig?: {
      servers?: Array<{
        host?: string;
        port?: number;
        securePort?: number;
        realm?: number;
        courseId?: number;
      }>;
    };
  };
}

interface RawRenewResponse {
  relaySessionId?: number;
  expiration?: number;
}

function httpFetch(url: string, init: RequestInit): Promise<Response> {
  if (typeof net?.fetch === 'function') {
    return net.fetch(url, init);
  }
  return fetch(url, init);
}

function parseNameAndTeam(firstNameRaw: string, lastNameRaw: string): {
  displayName: string;
  team: string;
} {
  const firstName = firstNameRaw.trim();
  let lastName = lastNameRaw.trim();
  let team = 'ZWIFT';

  const bracketMatch = lastName.match(
    /\[([A-Za-z0-9\-_. ]{1,8})\]|\(([A-Za-z0-9\-_. ]{1,8})\)/
  );
  if (bracketMatch) {
    const extracted = (bracketMatch[1] ?? bracketMatch[2] ?? '').trim().toUpperCase();
    if (extracted.length > 0) {
      team = extracted.slice(0, 6);
    }
    lastName = lastName.replace(bracketMatch[0], '').trim();
  }

  const initial = firstName.length > 0 ? `${firstName.charAt(0)}. ` : '';
  const displayName = `${initial}${lastName || firstName || 'Zwifter'}`.trim();
  return { displayName, team };
}

async function revokeZwiftRefreshToken(refreshToken: string): Promise<void> {
  if (!refreshToken) {
    return;
  }
  try {
    const body = new URLSearchParams({
      client_id: ZWIFT_CLIENT_ID,
      refresh_token: refreshToken,
    });
    await httpFetch(OAUTH_LOGOUT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
  } catch {
    // Ignoré si le réseau coupe pendant la révocation
  }
}

class MonitorOAuthSession {
  private readonly onRefreshTokenUpdated: (email: string, refreshToken: string) => void;

  private email: string | null = null;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private expiresAtMs = 0;
  private refreshTimer: NodeJS.Timeout | null = null;
  private pendingRefresh: Promise<void> | null = null;

  constructor(onRefreshTokenUpdated: (email: string, refreshToken: string) => void) {
    this.onRefreshTokenUpdated = onRefreshTokenUpdated;
  }

  public restoreSecret(secret: AccountSecret): void {
    this.email = secret.email;
    this.refreshToken = secret.refreshToken;
  }

  public getEmail(): string | null {
    return this.email;
  }

  public getSecret(): AccountSecret | null {
    if (this.email && this.refreshToken) {
      return { email: this.email, refreshToken: this.refreshToken };
    }
    return null;
  }

  public clear(purgeRefreshToken: boolean): void {
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.accessToken = null;
    this.expiresAtMs = 0;
    if (purgeRefreshToken) {
      this.email = null;
      this.refreshToken = null;
    }
  }

  public async loginWithPassword(email: string, password: string): Promise<void> {
    const trimmedEmail = email.trim();
    const body = new URLSearchParams({
      client_id: ZWIFT_CLIENT_ID,
      grant_type: 'password',
      username: trimmedEmail,
      password,
    });

    const response = await httpFetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'Zwift-Api-Version': '2.6',
      },
      body: body.toString(),
    });

    const data = (await response.json().catch(() => ({}))) as Partial<OAuthTokenResponse>;
    if (!response.ok || !data.access_token) {
      const reason =
        response.status === 401 || response.status === 400
          ? 'Identifiants refusés pour le compte Monitor.'
          : `Échec OAuth2 sur le compte Monitor (HTTP ${response.status}).`;
      throw new Error(reason);
    }

    this.email = trimmedEmail;
    this.applyTokens(data as OAuthTokenResponse);
  }

  public async ensureValidToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.expiresAtMs - 15_000) {
      return this.accessToken;
    }
    await this.refreshAccessToken();
    if (!this.accessToken) {
      throw new Error("Jeton d'accès indisponible pour le compte Monitor.");
    }
    return this.accessToken;
  }

  public async refreshAccessToken(): Promise<void> {
    if (this.pendingRefresh) {
      return this.pendingRefresh;
    }
    this.pendingRefresh = this.performRefresh().finally(() => {
      this.pendingRefresh = null;
    });
    return this.pendingRefresh;
  }

  private async performRefresh(): Promise<void> {
    if (!this.refreshToken) {
      throw new Error('Aucun refresh_token enregistré pour le compte Monitor.');
    }

    const body = new URLSearchParams({
      client_id: ZWIFT_CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: this.refreshToken,
    });

    const response = await httpFetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'Zwift-Api-Version': '2.6',
      },
      body: body.toString(),
    });

    const data = (await response.json().catch(() => ({}))) as Partial<OAuthTokenResponse>;
    if (!response.ok || !data.access_token) {
      if (response.status === 400 || response.status === 401) {
        this.clear(true);
        throw new Error(
          'La session enregistrée du compte Monitor a expiré. Veuillez reconnecter le compte Monitor.'
        );
      }
      throw new Error(
        `Échec temporaire du rafraîchissement OAuth2 Monitor (HTTP ${response.status}).`
      );
    }

    this.applyTokens(data as OAuthTokenResponse);
  }

  private applyTokens(token: OAuthTokenResponse): void {
    this.accessToken = token.access_token;
    if (token.refresh_token) {
      this.refreshToken = token.refresh_token;
      if (this.email) {
        this.onRefreshTokenUpdated(this.email, token.refresh_token);
      }
    }

    const expiresInSec = Math.max(60, Number(token.expires_in) || 3600);
    this.expiresAtMs = Date.now() + expiresInSec * 1000;

    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
    }
    const delayMs = Math.max(30_000, Math.floor(expiresInSec * 500));
    this.refreshTimer = setTimeout(() => {
      void this.refreshAccessToken().catch(() => {});
    }, delayMs);
  }
}

export class ZwiftAuth {
  private readonly persistence: ZwiftPersistenceAdapter;
  private readonly monitorSession: MonitorOAuthSession;

  private readonly loginRequestType: protobuf.Type;
  private readonly loginResponseType: protobuf.Type;
  private readonly renewRequestType: protobuf.Type;
  private readonly renewResponseType: protobuf.Type;
  private readonly playerStateType: protobuf.Type;

  private monitorRiderId: number | null = null;
  private riderProfileCache = new Map<number, CachedRiderProfile>();
  private inFlightProfileRequests = new Map<number, Promise<CachedRiderProfile | null>>();
  private eventSubgroupCache = new Map<number, CachedEventSubgroupInfo | null>();
  private inFlightEventSubgroupRequests = new Map<
    number,
    Promise<CachedEventSubgroupInfo | null>
  >();

  constructor(persistence: ZwiftPersistenceAdapter) {
    this.persistence = persistence;

    const protoRoot = getZwiftProtoRoot();
    this.loginRequestType = protoRoot.lookupType('zwift.LoginRequest');
    this.loginResponseType = protoRoot.lookupType('zwift.LoginResponse');
    this.renewRequestType = protoRoot.lookupType('zwift.RelaySessionRenewRequest');
    this.renewResponseType = protoRoot.lookupType('zwift.RelaySessionRenewResponse');
    this.playerStateType = protoRoot.lookupType('zwift.PlayerState');

    this.monitorSession = new MonitorOAuthSession(() => {
      this.persistMonitorSecretToDisk();
    });

    const restoredMonitor = this.readAndMigrateMonitorSecret();
    if (restoredMonitor) {
      this.monitorSession.restoreSecret(restoredMonitor);
    }
  }

  public getMainProfile(): MainRiderProfile | null {
    return this.persistence.loadMainProfile();
  }

  public saveMainProfileManual(input: ManualMainProfileInput): MainRiderProfile {
    const riderId = Math.round(Number(input.riderId));
    if (!Number.isFinite(riderId) || riderId <= 0) {
      throw new Error('Veuillez saisir un identifiant Zwift (riderId) valide supérieur à 0.');
    }

    const name = input.name.trim() || `Zwifter #${riderId}`;
    const weightKg = Math.min(180, Math.max(35, Number(Number(input.weightKg).toFixed(1)) || 80));
    const ftp = Math.min(600, Math.max(60, Math.round(Number(input.ftp)) || 250));

    const saved: MainRiderProfile = {
      riderId,
      name,
      weightKg,
      ftp,
      syncedAt: new Date().toISOString(),
    };

    this.persistence.saveMainProfile(saved);
    return saved;
  }

  /**
   * Authentification "One-Shot" sur le compte principal :
   * récupère riderId / nom / poids / FTP, sauvegarde mainProfile dans electron-store,
   * puis déconnecte immédiatement la session OAuth2 (logout Keycloak) et efface tous les tokens.
   */
  public async syncMainProfileOnce(
    email: string,
    password: string
  ): Promise<MainRiderProfile> {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      throw new Error(
        'Veuillez renseigner l’email et le mot de passe du compte principal à synchroniser.'
      );
    }

    let tempAccessToken = '';
    let tempRefreshToken = '';

    try {
      const tokenBody = new URLSearchParams({
        client_id: ZWIFT_CLIENT_ID,
        grant_type: 'password',
        username: trimmedEmail,
        password,
      });

      const tokenResp = await httpFetch(OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'Zwift-Api-Version': '2.6',
        },
        body: tokenBody.toString(),
      });

      const tokenData = (await tokenResp
        .json()
        .catch(() => ({}))) as Partial<OAuthTokenResponse>;

      if (!tokenResp.ok || !tokenData.access_token) {
        const reason =
          tokenResp.status === 401 || tokenResp.status === 400
            ? 'Identifiants refusés pour le compte principal.'
            : `Échec d'authentification ponctuelle (HTTP ${tokenResp.status}).`;
        throw new Error(reason);
      }

      tempAccessToken = tokenData.access_token;
      tempRefreshToken = tokenData.refresh_token ?? '';

      const profileResp = await httpFetch(`${ZWIFT_API_BASE}/api/profiles/me`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${tempAccessToken}`,
          Accept: 'application/json',
          'Zwift-Api-Version': '2.6',
        },
      });

      if (!profileResp.ok) {
        throw new Error(
          `Impossible de lire le profil du compte principal (HTTP ${profileResp.status}).`
        );
      }

      const raw = (await profileResp.json()) as RawZwiftProfileJson;
      const riderId = Number(raw.id);
      if (!riderId || Number.isNaN(riderId)) {
        throw new Error('Profil Zwift invalide : identifiant riderId manquant.');
      }

      const fullName = `${(raw.firstName ?? '').trim()} ${(raw.lastName ?? '').trim()}`.trim();
      const weightGrams = Number(raw.weight);
      const weightKg =
        !Number.isNaN(weightGrams) && weightGrams > 20_000
          ? Number((weightGrams / 1000).toFixed(1))
          : 80;

      const rawFtp = Number(raw.ftp);
      const ftp = !Number.isNaN(rawFtp) && rawFtp >= 80 ? Math.round(rawFtp) : 250;

      const mainProfile: MainRiderProfile = {
        riderId,
        name: fullName || `Zwifter #${riderId}`,
        weightKg,
        ftp,
        syncedAt: new Date().toISOString(),
      };

      this.persistence.saveMainProfile(mainProfile);
      return mainProfile;
    } finally {
      // Déconnexion immédiate et systématique sur le serveur OAuth Zwift + purge mémoire
      const tokenToRevoke = tempRefreshToken;
      tempAccessToken = '';
      tempRefreshToken = '';
      if (tokenToRevoke) {
        await revokeZwiftRefreshToken(tokenToRevoke);
      }
    }
  }

  public hasSavedMonitorCredentials(): boolean {
    return Boolean(this.readAndMigrateMonitorSecret()?.refreshToken);
  }

  public getSavedMonitorEmail(): string | null {
    return (
      this.monitorSession.getEmail() ??
      this.readAndMigrateMonitorSecret()?.email ??
      null
    );
  }

  public getMonitorRiderId(): number | null {
    return this.monitorRiderId;
  }

  public clearMonitorSession(purgeSavedCredentials: boolean): void {
    this.monitorSession.clear(purgeSavedCredentials);
    this.monitorRiderId = null;
    if (purgeSavedCredentials) {
      this.persistence.saveEncryptedMonitorAuth(null);
    }
  }

  private persistMonitorSecretToDisk(): void {
    const monitorSecret = this.monitorSession.getSecret();
    if (!monitorSecret) {
      return;
    }

    try {
      if (!safeStorage.isEncryptionAvailable()) {
        return;
      }
      const payload: MonitorPersistedSecretV3 = {
        version: 3,
        monitor: monitorSecret,
      };
      const encrypted = safeStorage.encryptString(JSON.stringify(payload));
      this.persistence.saveEncryptedMonitorAuth(encrypted.toString('base64'));
    } catch {
      console.warn('[ZwiftAuth] Échec du chiffrement safeStorage du jeton Monitor.');
    }
  }

  private readAndMigrateMonitorSecret(): AccountSecret | null {
    const encoded = this.persistence.loadEncryptedMonitorAuth();
    if (!encoded) {
      return null;
    }
    try {
      if (!safeStorage.isEncryptionAvailable()) {
        return null;
      }
      const rawJson = safeStorage.decryptString(Buffer.from(encoded, 'base64'));
      const parsed = JSON.parse(rawJson) as
        | Partial<MonitorPersistedSecretV3>
        | LegacyDualPersistedSecretV2;

      // Migration transparente : si un ancien blob v2 contenait encore un token 'main', on le révoque et on l'efface du disque
      if (parsed.version === 2 && parsed.monitor?.email && parsed.monitor?.refreshToken) {
        if (parsed.main?.refreshToken) {
          void revokeZwiftRefreshToken(parsed.main.refreshToken);
        }
        const migrated: MonitorPersistedSecretV3 = {
          version: 3,
          monitor: {
            email: parsed.monitor.email,
            refreshToken: parsed.monitor.refreshToken,
          },
        };
        const reEncrypted = safeStorage.encryptString(JSON.stringify(migrated));
        this.persistence.saveEncryptedMonitorAuth(reEncrypted.toString('base64'));
        return migrated.monitor;
      }

      if (
        parsed.version === 3 &&
        typeof parsed.monitor?.email === 'string' &&
        typeof parsed.monitor?.refreshToken === 'string'
      ) {
        return parsed.monitor;
      }
      return null;
    } catch {
      return null;
    }
  }

  public async loginMonitorWithPassword(payload: MonitorLoginPayload): Promise<number> {
    const email = payload.email.trim();
    if (!email || !payload.password) {
      throw new Error(
        'Veuillez renseigner l’email et le mot de passe du compte Monitor.'
      );
    }

    await this.monitorSession.loginWithPassword(email, payload.password);
    this.persistMonitorSecretToDisk();
    return this.fetchAndValidateMonitorRiderId();
  }

  public async loginMonitorWithSavedToken(): Promise<number> {
    const saved = this.readAndMigrateMonitorSecret();
    if (!saved) {
      throw new Error(
        'Aucune session Monitor enregistrée. Veuillez connecter le compte Monitor.'
      );
    }

    this.monitorSession.restoreSecret(saved);
    await this.monitorSession.refreshAccessToken();
    return this.fetchAndValidateMonitorRiderId();
  }

  private async fetchAndValidateMonitorRiderId(): Promise<number> {
    const token = await this.monitorSession.ensureValidToken();
    const response = await httpFetch(`${ZWIFT_API_BASE}/api/profiles/me`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Zwift-Api-Version': '2.6',
        Platform: 'PC',
        Source: 'Game Client',
        'User-Agent': 'CNL/3.44.0 (Windows NT 10.0; Win64; x64) zwift/1.0.122968 game/1.54.0',
      },
    });

    if (!response.ok) {
      throw new Error(
        `Impossible de récupérer le profil du compte Monitor (HTTP ${response.status}).`
      );
    }

    const raw = (await response.json()) as RawZwiftProfileJson;
    const monitorId = Number(raw.id);
    if (!monitorId || Number.isNaN(monitorId)) {
      throw new Error('Profil Zwift invalide pour le compte Monitor (riderId manquant).');
    }

    const cachedMain = this.getMainProfile();
    if (cachedMain && cachedMain.riderId === monitorId) {
      this.clearMonitorSession(true);
      throw new Error(
        'Le compte Monitor a le même riderId que votre profil principal ! Utilisez un compte secondaire gratuit dédié au Monitor pour ne pas déconnecter Zwift Companion.'
      );
    }

    this.monitorRiderId = monitorId;
    return monitorId;
  }

  public async createMonitorRelaySession(options?: {
    forceTokenRefresh?: boolean;
  }): Promise<ZwiftRelaySessionConfig> {
    if (options?.forceTokenRefresh) {
      await this.monitorSession.refreshAccessToken();
    }

    if (!this.monitorRiderId) {
      await this.fetchAndValidateMonitorRiderId();
    }

    const requestRelayLogin = async (token: string, aesKey: Buffer): Promise<Response> => {
      const reqMessage = this.loginRequestType.create({ aesKey });
      const reqBytes = this.loginRequestType.encode(reqMessage).finish();

      return httpFetch(`${ZWIFT_API_BASE}/api/users/login`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/x-protobuf-lite; version=2.0',
          Accept: 'application/x-protobuf-lite',
          Platform: 'PC',
          Source: 'Game Client',
          'User-Agent':
            'CNL/3.44.0 (Windows NT 10.0; Win64; x64) zwift/1.0.122968 game/1.54.0',
        },
        body: Buffer.from(reqBytes),
      });
    };

    const aesKey = crypto.randomBytes(16);
    let token = await this.monitorSession.ensureValidToken();
    let response = await requestRelayLogin(token, aesKey);

    if (response.status === 401 || response.status === 403) {
      await this.monitorSession.refreshAccessToken();
      token = await this.monitorSession.ensureValidToken();
      response = await requestRelayLogin(token, aesKey);
    }

    if (!response.ok) {
      throw new Error(
        `Échec d'initialisation de la session relais Monitor (HTTP ${response.status}).`
      );
    }

    const respBuffer = Buffer.from(await response.arrayBuffer());
    const decoded = this.loginResponseType.decode(respBuffer);
    const loginObj = this.loginResponseType.toObject(decoded, {
      longs: Number,
      defaults: true,
    }) as RawLoginResponse;

    const relaySessionId = Number(loginObj.relaySessionId ?? 0);
    if (!relaySessionId) {
      throw new Error('Session relais Zwift invalide : relaySessionId absent.');
    }

    const rawServers = loginObj.session?.tcpConfig?.servers ?? [];
    const tcpServers: TcpServerEndpoint[] = rawServers
      .filter((s) => Boolean(s.host))
      .map((s) => ({
        host: String(s.host),
        port: Number(s.port || 3023),
        securePort: Number(s.securePort || 3025),
        realm: Number(s.realm || 0),
        courseId: Number(s.courseId || 0),
      }));

    if (tcpServers.length === 0) {
      throw new Error('Aucun serveur relais TCP/UDP retourné par Zwift.');
    }

    const serverTimeSec = Number(loginObj.session?.time ?? 0);
    const serverTimeMs = serverTimeSec > 0 ? serverTimeSec * 1000 : Date.now();
    const expirationMinutes = Math.max(5, Number(loginObj.expiration || 60));
    const expiresAtMs = Date.now() + expirationMinutes * 60_000;

    return {
      relaySessionId,
      aesKey,
      tcpServers,
      serverTimeMs,
      expiresAtMs,
      monitorRiderId: this.monitorRiderId!,
    };
  }

  public async renewMonitorRelaySession(
    relaySessionId: number,
    aesKey: Buffer
  ): Promise<number> {
    const token = await this.monitorSession.ensureValidToken();
    const reqMsg = this.renewRequestType.create({ relaySessionId, aesKey });
    const reqBytes = this.renewRequestType.encode(reqMsg).finish();

    const response = await httpFetch(`${ZWIFT_API_BASE}/relay/session/renew`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/x-protobuf-lite; version=2.0',
        Accept: 'application/x-protobuf-lite',
        Platform: 'PC',
        Source: 'Game Client',
      },
      body: Buffer.from(reqBytes),
    });

    if (!response.ok) {
      throw new Error(`Échec du renouvellement de session relais (HTTP ${response.status}).`);
    }

    const buf = Buffer.from(await response.arrayBuffer());
    const decoded = this.renewResponseType.decode(buf);
    const obj = this.renewResponseType.toObject(decoded, {
      longs: Number,
    }) as RawRenewResponse;

    const expirationMinutes = Math.max(5, Number(obj.expiration || 60));
    return Date.now() + expirationMinutes * 60_000;
  }

  public async fetchWorldPlayerState(riderId: number): Promise<RawWorldPlayerState | null> {
    try {
      const token = await this.monitorSession.ensureValidToken();
      const response = await httpFetch(
        `${ZWIFT_API_BASE}/relay/worlds/1/players/${riderId}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/x-protobuf-lite',
            Platform: 'PC',
            Source: 'Game Client',
          },
        }
      );

      if (response.status === 404 || response.status === 204) {
        return null;
      }
      if (!response.ok) {
        return null;
      }

      const buf = Buffer.from(await response.arrayBuffer());
      if (buf.byteLength === 0) {
        return null;
      }

      const decoded = this.playerStateType.decode(buf);
      return this.playerStateType.toObject(decoded, {
        longs: Number,
        defaults: false,
      }) as RawWorldPlayerState;
    } catch {
      return null;
    }
  }

  public getCachedRiderProfile(riderId: number): CachedRiderProfile | undefined {
    return this.riderProfileCache.get(riderId);
  }

  public async resolveRiderProfile(riderId: number): Promise<CachedRiderProfile | null> {
    const cached = this.riderProfileCache.get(riderId);
    if (cached) {
      return cached;
    }

    const existing = this.inFlightProfileRequests.get(riderId);
    if (existing) {
      return existing;
    }

    const request = (async (): Promise<CachedRiderProfile | null> => {
      try {
        const token = await this.monitorSession.ensureValidToken();
        const response = await httpFetch(`${ZWIFT_API_BASE}/api/profiles/${riderId}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Zwift-Api-Version': '2.6',
          },
        });

        if (!response.ok) {
          return null;
        }

        const raw = (await response.json()) as RawZwiftProfileJson;
        const { displayName, team } = parseNameAndTeam(
          raw.firstName ?? '',
          raw.lastName ?? `#${riderId}`
        );
        const weightGrams = Number(raw.weight);
        const weightKg =
          !Number.isNaN(weightGrams) && weightGrams > 20_000
            ? Number((weightGrams / 1000).toFixed(1))
            : 75;

        const entry: CachedRiderProfile = {
          riderId,
          displayName,
          team,
          weightKg,
        };

        if (this.riderProfileCache.size >= 300) {
          const oldestKey = this.riderProfileCache.keys().next().value;
          if (oldestKey !== undefined) {
            this.riderProfileCache.delete(oldestKey);
          }
        }
        this.riderProfileCache.set(riderId, entry);
        return entry;
      } catch {
        return null;
      } finally {
        this.inFlightProfileRequests.delete(riderId);
      }
    })();

    this.inFlightProfileRequests.set(riderId, request);
    return request;
  }

  public getCachedEventSubgroupInfo(
    eventSubgroupId: number
  ): CachedEventSubgroupInfo | null | undefined {
    return this.eventSubgroupCache.get(eventSubgroupId);
  }

  public async resolveEventSubgroupInfo(
    eventSubgroupId: number
  ): Promise<CachedEventSubgroupInfo | null> {
    if (!eventSubgroupId || eventSubgroupId <= 0) {
      return null;
    }

    if (this.eventSubgroupCache.has(eventSubgroupId)) {
      return this.eventSubgroupCache.get(eventSubgroupId) ?? null;
    }

    const existing = this.inFlightEventSubgroupRequests.get(eventSubgroupId);
    if (existing) {
      return existing;
    }

    const request = (async (): Promise<CachedEventSubgroupInfo | null> => {
      try {
        const token = await this.monitorSession.ensureValidToken();
        const response = await httpFetch(
          `${ZWIFT_API_BASE}/api/events/subgroups/${eventSubgroupId}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
              'Zwift-Api-Version': '2.6',
            },
          }
        );

        if (!response.ok) {
          this.eventSubgroupCache.set(eventSubgroupId, null);
          return null;
        }

        const raw = (await response.json()) as RawEventSubgroupJson;
        const distMeters = Number(raw.distanceInMeters);
        const lapsNum = Number(raw.laps);
        const durationSec = Number(raw.durationInSeconds);
        const routeIdNum = Number(raw.routeId);

        const info: CachedEventSubgroupInfo = {
          eventSubgroupId,
          name: (raw.name ?? '').trim(),
          routeId:
            Number.isFinite(routeIdNum) && routeIdNum > 0 ? routeIdNum >>> 0 : null,
          distanceInMeters:
            Number.isFinite(distMeters) && distMeters > 0 ? distMeters : null,
          laps: Number.isFinite(lapsNum) && lapsNum > 0 ? Math.round(lapsNum) : null,
          durationInSeconds:
            Number.isFinite(durationSec) && durationSec > 0
              ? Math.round(durationSec)
              : null,
        };

        this.eventSubgroupCache.set(eventSubgroupId, info);
        return info;
      } catch {
        return null;
      } finally {
        this.inFlightEventSubgroupRequests.delete(eventSubgroupId);
      }
    })();

    this.inFlightEventSubgroupRequests.set(eventSubgroupId, request);
    return request;
  }
}
