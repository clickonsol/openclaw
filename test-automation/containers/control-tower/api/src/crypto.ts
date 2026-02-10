import * as crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32;
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

export interface EncryptedData {
  key_version: number;
  nonce: string;
  auth_tag: string;
  encrypted_dek: string;
  encrypted_payload: string;
}

export class SecretsEncryption {
  private masterKey: Buffer;
  private keyVersion: number;

  constructor(masterKeyHex: string, keyVersion: number = 1) {
    if (!masterKeyHex) {
      throw new Error('Master key is required');
    }
    
    this.masterKey = Buffer.from(masterKeyHex, 'hex');
    
    if (this.masterKey.length !== KEY_LENGTH) {
      throw new Error(`Master key must be ${KEY_LENGTH} bytes (${KEY_LENGTH * 2} hex chars)`);
    }
    
    this.keyVersion = keyVersion;
  }

  encrypt(payload: Record<string, string>): EncryptedData {
    const dek = crypto.randomBytes(KEY_LENGTH);
    const payloadJson = JSON.stringify(payload);
    const payloadBuffer = Buffer.from(payloadJson, 'utf8');
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, dek, iv);
    
    const encryptedPayload = Buffer.concat([
      cipher.update(payloadBuffer),
      cipher.final()
    ]);
    
    const authTag = cipher.getAuthTag();
    const dekIv = crypto.randomBytes(IV_LENGTH);
    const dekCipher = crypto.createCipheriv(ALGORITHM, this.masterKey, dekIv);
    
    const encryptedDek = Buffer.concat([
      dekCipher.update(dek),
      dekCipher.final()
    ]);
    
    const dekAuthTag = dekCipher.getAuthTag();

    return {
      key_version: this.keyVersion,
      nonce: Buffer.concat([iv, dekIv]).toString('base64'),
      auth_tag: Buffer.concat([authTag, dekAuthTag]).toString('base64'),
      encrypted_dek: encryptedDek.toString('base64'),
      encrypted_payload: encryptedPayload.toString('base64'),
    };
  }

  decrypt(encrypted: EncryptedData): Record<string, string> {
    if (encrypted.key_version !== this.keyVersion) {
      throw new Error(`Key version mismatch: expected ${this.keyVersion}, got ${encrypted.key_version}`);
    }

    const nonceBuffer = Buffer.from(encrypted.nonce, 'base64');
    const authTagBuffer = Buffer.from(encrypted.auth_tag, 'base64');
    
    const payloadIv = nonceBuffer.subarray(0, IV_LENGTH);
    const dekIv = nonceBuffer.subarray(IV_LENGTH, IV_LENGTH * 2);
    
    const payloadAuthTag = authTagBuffer.subarray(0, AUTH_TAG_LENGTH);
    const dekAuthTag = authTagBuffer.subarray(AUTH_TAG_LENGTH, AUTH_TAG_LENGTH * 2);

    const dekDecipher = crypto.createDecipheriv(ALGORITHM, this.masterKey, dekIv);
    dekDecipher.setAuthTag(dekAuthTag);
    
    const dek = Buffer.concat([
      dekDecipher.update(Buffer.from(encrypted.encrypted_dek, 'base64')),
      dekDecipher.final()
    ]);

    const payloadDecipher = crypto.createDecipheriv(ALGORITHM, dek, payloadIv);
    payloadDecipher.setAuthTag(payloadAuthTag);
    
    const decryptedPayload = Buffer.concat([
      payloadDecipher.update(Buffer.from(encrypted.encrypted_payload, 'base64')),
      payloadDecipher.final()
    ]);

    return JSON.parse(decryptedPayload.toString('utf8'));
  }

  static generateMasterKey(): string {
    return crypto.randomBytes(KEY_LENGTH).toString('hex');
  }
}

export function redactSecrets(text: string, secretKeys: string[]): string {
  let redacted = text;
  
  const patterns = [
    /(_KEY|_TOKEN|_PASSWORD|_SECRET)=([^\s]+)/gi,
    /(https?:\/\/)[^:]+:([^@]+)@/gi,
  ];
  
  patterns.forEach(pattern => {
    redacted = redacted.replace(pattern, (match, p1, p2) => {
      if (p2) {
        return match.replace(p2, '***REDACTED***');
      }
      return match;
    });
  });

  secretKeys.forEach(key => {
    const keyPattern = new RegExp(`${key}["\']?\\s*[:=]\\s*["\']?([^"'\s,}]+)`, 'gi');
    redacted = redacted.replace(keyPattern, (match, value) => {
      return match.replace(value, '***REDACTED***');
    });
  });

  return redacted;
}
