import crypto from 'crypto';

export type RelayDeviceType = 'game' | 'companion';
export type RelayChannelRole = 'udpClient' | 'udpServer' | 'tcpClient' | 'tcpServer';

const DEVICE_TYPE_IDS: Record<RelayDeviceType, number> = {
  game: 1,
  companion: 2,
};

const CHANNEL_ROLE_IDS: Record<RelayChannelRole, number> = {
  udpClient: 1,
  udpServer: 2,
  tcpClient: 3,
  tcpServer: 4,
};

export const HEADER_FLAGS = {
  SEQNO: 1,
  CONN_ID: 2,
  RELAY_ID: 4,
} as const;

export class RelayIV {
  public seqno = 0;
  public readonly connId: number;
  private readonly baseBuffer: Buffer;

  constructor(options: {
    deviceType: RelayDeviceType;
    channelRole: RelayChannelRole;
    connId: number;
  }) {
    this.connId = options.connId & 0xffff;
    this.baseBuffer = Buffer.alloc(12, 0);
    this.baseBuffer.writeUInt16BE(DEVICE_TYPE_IDS[options.deviceType], 2);
    this.baseBuffer.writeUInt16BE(CHANNEL_ROLE_IDS[options.channelRole], 4);
    this.baseBuffer.writeUInt16BE(this.connId, 6);
  }

  public toBuffer(seqnoOverride: number = this.seqno): Buffer {
    const iv = Buffer.from(this.baseBuffer);
    iv.writeUInt32BE(seqnoOverride >>> 0, 8);
    return iv;
  }
}

export class RelayChannelCrypto {
  public readonly connId: number;
  public readonly relayId: number;
  private readonly aesKey: Buffer;
  public readonly sendIV: RelayIV;
  public readonly recvIV: RelayIV;

  constructor(options: {
    protocol: 'tcp' | 'udp';
    connId: number;
    relayId: number;
    aesKey: Buffer;
  }) {
    this.connId = options.connId & 0xffff;
    this.relayId = options.relayId >>> 0;
    this.aesKey = options.aesKey;

    this.sendIV = new RelayIV({
      deviceType: 'game',
      channelRole: options.protocol === 'tcp' ? 'tcpClient' : 'udpClient',
      connId: this.connId,
    });

    this.recvIV = new RelayIV({
      deviceType: 'game',
      channelRole: options.protocol === 'tcp' ? 'tcpServer' : 'udpServer',
      connId: this.connId,
    });
  }

  public encodeHeader(options: { hello?: boolean; forceSeq?: boolean }): Buffer {
    let flags = 0;
    let offset = 1;
    const header = Buffer.allocUnsafe(11);

    if (options.hello) {
      flags |= HEADER_FLAGS.RELAY_ID | HEADER_FLAGS.CONN_ID;
      header.writeUInt32BE(this.relayId, offset);
      header.writeUInt16BE(this.sendIV.connId, offset + 4);
      offset += 6;
    }

    if ((options.hello && this.sendIV.seqno > 0) || options.forceSeq) {
      flags |= HEADER_FLAGS.SEQNO;
      header.writeUInt32BE(this.sendIV.seqno >>> 0, offset);
      offset += 4;
    }

    header.writeUInt8(flags, 0);
    return header.subarray(0, offset);
  }

  public encrypt(aad: Buffer, plaintext: Buffer): Buffer {
    const cipher = crypto.createCipheriv(
      'aes-128-gcm',
      this.aesKey,
      this.sendIV.toBuffer(),
      { authTagLength: 4 }
    );
    cipher.setAAD(aad);
    const part1 = cipher.update(plaintext);
    const part2 = cipher.final();
    const authTag = cipher.getAuthTag();
    this.sendIV.seqno = (this.sendIV.seqno + 1) >>> 0;
    return Buffer.concat([part1, part2, authTag]);
  }

  public decrypt(packet: Buffer): Buffer {
    if (packet.byteLength < 5) {
      throw new Error('Paquet chiffré Zwift trop court.');
    }

    const flags = packet.readUInt8(0);
    let headerOffset = 1;

    if (flags & HEADER_FLAGS.RELAY_ID) {
      if (packet.byteLength < headerOffset + 4 + 4) {
        throw new Error('En-tête relayId tronqué.');
      }
      const packetRelayId = packet.readUInt32BE(headerOffset);
      if (packetRelayId !== this.relayId) {
        throw new Error('Relay ID incohérent sur le canal Zwift.');
      }
      headerOffset += 4;
    }

    if (flags & HEADER_FLAGS.CONN_ID) {
      if (packet.byteLength < headerOffset + 2 + 4) {
        throw new Error('En-tête connId tronqué.');
      }
      const packetConnId = packet.readUInt16BE(headerOffset);
      if (packetConnId !== this.connId) {
        throw new Error('Conn ID incohérent sur le canal Zwift.');
      }
      headerOffset += 2;
    }

    let seqno = this.recvIV.seqno;
    if (flags & HEADER_FLAGS.SEQNO) {
      if (packet.byteLength < headerOffset + 4 + 4) {
        throw new Error('En-tête seqno tronqué.');
      }
      seqno = packet.readUInt32BE(headerOffset);
      headerOffset += 4;
    }

    const aad = packet.subarray(0, headerOffset);
    const authTag = packet.subarray(packet.byteLength - 4);
    const ciphertext = packet.subarray(headerOffset, packet.byteLength - 4);

    const decipher = crypto.createDecipheriv(
      'aes-128-gcm',
      this.aesKey,
      this.recvIV.toBuffer(seqno),
      { authTagLength: 4 }
    );
    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);

    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    this.recvIV.seqno = (seqno + 1) >>> 0;
    return plain;
  }
}
