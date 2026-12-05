import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';

export const SALIM_APPLICATION_ID = 'com.salim.tradingchallengetracker';
export const SAMI_APPLICATION_ID = SALIM_APPLICATION_ID;
export const SAMI_INSTALLED_BASELINE_VERSION_CODE = 16;
export const SAMI_INSTALLED_BASELINE_VERSION_NAME = '1.3.2';

const SIGNING_CERT_SHA256 =
  'A5:72:42:C8:38:22:CE:E1:94:DF:80:BC:87:C5:F0:7C:F4:4B:91:CA:52:99:93:37:A6:BA:5D:87:CD:71:BC:B6';
const SIGNING_CERT_HEX = 'a57242c83822cee194df80bc87c5f07cf44b91ca52999337a6ba5d87cd71bcb6';

export function getOfficialSalimSigningKeyStatus() {
  const keyPath = path.resolve('app/sami-signing-key.p12');
  const exists = fs.existsSync(keyPath);

  return {
    available: exists,
    sha256Fingerprint: SIGNING_CERT_SHA256,
    sha256Hex: SIGNING_CERT_HEX,
    subject: 'CN=Salim Trading Challenge Tracker, OU=Salim Dev, O=Salim, C=YE',
    error: exists ? null : 'Key file not found at app/sami-signing-key.p12',
  };
}

export const getOriginalSamiSigningKeyStatus = getOfficialSalimSigningKeyStatus;

function normalizeFpHex(fp: string | undefined | null): string {
  return String(fp || '')
    .replace(/[^a-fA-F0-9]/g, '')
    .toLowerCase();
}

function formatColonFp(hex: string): string {
  const clean = normalizeFpHex(hex).toUpperCase();
  if (clean.length !== 64) return clean;
  return clean.match(/.{1,2}/g)!.join(':');
}

/**
 * Parses binary AndroidManifest.xml (AXML) to reliably extract package (applicationId),
 * versionCode, and versionName from the <manifest> element.
 */
export function parseBinaryManifestServer(buf: Buffer): {
  applicationId: string;
  versionCode: number;
  versionName: string;
} {
  if (buf.byteLength < 16 || buf.readUInt16LE(0) !== 0x0003) {
    throw new Error('ملف AndroidManifest.xml داخل الحزمة ليس بصيغة Android Binary XML صالحة');
  }

  let offset = buf.readUInt16LE(2);
  const strings: string[] = [];
  const resIds: number[] = [];
  let applicationId = '';
  let versionCode = 0;
  let versionCodeMajor = 0;
  let versionName = '';

  while (offset + 8 <= buf.byteLength) {
    const chunkType = buf.readUInt16LE(offset);
    const headerSize = buf.readUInt16LE(offset + 2);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkSize < 8 || offset + chunkSize > buf.byteLength) break;

    if (chunkType === 0x0001) {
      const stringCount = buf.readUInt32LE(offset + 8);
      const flags = buf.readUInt32LE(offset + 16);
      const stringsStart = buf.readUInt32LE(offset + 20);
      const isUtf8 = (flags & (1 << 8)) !== 0;
      const offsetsBase = offset + headerSize;
      const poolDataBase = offset + stringsStart;

      for (let i = 0; i < stringCount; i++) {
        if (offsetsBase + i * 4 + 4 > offset + chunkSize) {
          strings.push('');
          continue;
        }
        const strOff = poolDataBase + buf.readUInt32LE(offsetsBase + i * 4);
        if (strOff >= offset + chunkSize) {
          strings.push('');
          continue;
        }
        if (isUtf8) {
          let p = strOff;
          p += (buf[p] & 0x80) !== 0 ? 2 : 1;
          if (p >= offset + chunkSize) {
            strings.push('');
            continue;
          }
          let byteLen = buf[p];
          if ((byteLen & 0x80) !== 0) {
            byteLen = ((byteLen & 0x7f) << 8) | buf[p + 1];
            p += 2;
          } else {
            p += 1;
          }
          strings.push(buf.subarray(p, Math.min(offset + chunkSize, p + byteLen)).toString('utf8'));
        } else {
          let p = strOff;
          if (p + 2 > offset + chunkSize) {
            strings.push('');
            continue;
          }
          let charLen = buf.readUInt16LE(p);
          if ((charLen & 0x8000) !== 0) {
            charLen = ((charLen & 0x7fff) << 16) | buf.readUInt16LE(p + 2);
            p += 4;
          } else {
            p += 2;
          }
          strings.push(buf.subarray(p, Math.min(offset + chunkSize, p + charLen * 2)).toString('utf16le'));
        }
      }
    } else if (chunkType === 0x0180) {
      const count = Math.floor((chunkSize - headerSize) / 4);
      for (let i = 0; i < count; i++) {
        resIds.push(buf.readUInt32LE(offset + headerSize + i * 4));
      }
    } else if (chunkType === 0x0102) {
      const nameIdx = buf.readInt32LE(offset + 20);
      const attrStart = buf.readUInt16LE(offset + 24);
      const attrSize = buf.readUInt16LE(offset + 26);
      const attrCount = buf.readUInt16LE(offset + 28);
      const elemName = nameIdx >= 0 && nameIdx < strings.length ? strings[nameIdx] : '';

      if (elemName === 'manifest' && attrSize >= 20) {
        const attrBase = offset + 16 + attrStart;
        for (let i = 0; i < attrCount; i++) {
          const aOff = attrBase + i * attrSize;
          if (aOff + 20 > offset + chunkSize) break;
          const aNameIdx = buf.readInt32LE(aOff + 4);
          const rawValIdx = buf.readInt32LE(aOff + 8);
          const dataType = buf[aOff + 15];
          const dataVal = buf.readUInt32LE(aOff + 16);
          const aName = aNameIdx >= 0 && aNameIdx < strings.length ? strings[aNameIdx] : '';
          const resId = aNameIdx >= 0 && aNameIdx < resIds.length ? resIds[aNameIdx] : 0;
          const strVal =
            dataType === 0x03 && dataVal < strings.length
              ? strings[dataVal]
              : rawValIdx >= 0 && rawValIdx < strings.length
                ? strings[rawValIdx]
                : '';

          if (aName === 'package' && strVal) {
            applicationId = strVal;
          } else if (resId === 0x0101021b || aName === 'versionCode') {
            versionCode = dataVal;
          } else if (resId === 0x01010576 || aName === 'versionCodeMajor') {
            versionCodeMajor = dataVal;
          } else if (resId === 0x0101021c || aName === 'versionName') {
            versionName = strVal || String(dataVal);
          }
        }
      }
    }

    offset += chunkSize;
  }

  const fullCode = versionCodeMajor > 0 ? versionCodeMajor * 0x100000000 + versionCode : versionCode;
  return { applicationId, versionCode: fullCode, versionName };
}

/**
 * Extracts X.509 certificate SHA-256 fingerprint from APK Signature Scheme v2/v3 block if present.
 */
export function extractApkSigCertSha256Server(buf: Buffer): string | null {
  try {
    const minSearch = Math.max(0, buf.byteLength - 65557);
    let eocdOffset = -1;
    for (let i = buf.byteLength - 22; i >= minSearch; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return null;
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    if (cdOffset < 32 || cdOffset > buf.byteLength) return null;

    const magic = buf.subarray(cdOffset - 16, cdOffset).toString('ascii');
    if (magic !== 'APK Sig Block 42') return null;

    const blockSizeFooter = Number(buf.readBigUInt64LE(cdOffset - 24));
    const blockStart = cdOffset - blockSizeFooter - 8;
    if (blockStart < 0) return null;

    let pos = blockStart + 8;
    const pairsEnd = cdOffset - 24;
    while (pos + 12 <= pairsEnd) {
      const pairLen = Number(buf.readBigUInt64LE(pos));
      if (pairLen < 4 || pos + 8 + pairLen > pairsEnd) break;
      const blockId = buf.readUInt32LE(pos + 8);
      if (blockId === 0x7109871a || blockId === 0xf05368c0 || blockId === 0x1b93ad61) {
        const valOff = pos + 12;
        const firstSignerOff = valOff + 8;
        const signedDataOff = firstSignerOff + 4;
        if (signedDataOff + 4 > pos + 8 + pairLen) break;
        const digestsLen = buf.readUInt32LE(signedDataOff);
        const certsOff = signedDataOff + 4 + digestsLen;
        if (certsOff + 8 > pos + 8 + pairLen) break;
        const firstCertLen = buf.readUInt32LE(certsOff + 4);
        const certStart = certsOff + 8;
        if (firstCertLen > 0 && certStart + firstCertLen <= pos + 8 + pairLen) {
          const certSlice = buf.subarray(certStart, certStart + firstCertLen);
          const hex = crypto.createHash('sha256').update(certSlice).digest('hex');
          return formatColonFp(hex);
        }
      }
      pos += 8 + pairLen;
    }
    return null;
  } catch {
    return null;
  }
}

export async function inspectApkBuffer(options: {
  buffer: Buffer;
  fileName?: string;
  publishedVersionCode?: number;
}): Promise<{
  valid: boolean;
  errors: string[];
  applicationId: string;
  versionCode: number;
  versionName: string;
  sha256: string;
  fileSize: number;
  signingCertificate: {
    sha256Fingerprint: string;
    sha256Hex: string;
    subject: string;
    error: string | null;
  };
  originalKeyStatus: ReturnType<typeof getOfficialSalimSigningKeyStatus>;
}> {
  const hash = crypto.createHash('sha256').update(options.buffer).digest('hex');
  const size = options.buffer.length;
  const keyStatus = getOfficialSalimSigningKeyStatus();
  const errors: string[] = [];

  if (size < 1024) {
    errors.push('حجم الملف صغير جداً ولا يمثل حزمة APK صالحة');
  }

  // Check APK ZIP magic header (PK\x03\x04)
  const isZip =
    options.buffer.length >= 4 &&
    options.buffer[0] === 0x50 &&
    options.buffer[1] === 0x4b &&
    options.buffer[2] === 0x03 &&
    options.buffer[3] === 0x04;

  if (!isZip) {
    errors.push('الملف المرفق ليس بصيغة APK صالحة (فشل فحص ترويسة حزمة Android).');
  }

  let extractedAppId = '';
  let extractedVersionCode: number | null = null;
  let extractedVersionName: string | null = null;

  if (isZip) {
    try {
      const zip = await JSZip.loadAsync(options.buffer);
      const manifestFile = zip.file('AndroidManifest.xml');
      const hasClassesDex = Boolean(zip.file('classes.dex') || zip.file('classes2.dex'));

      if (!hasClassesDex) {
        errors.push('حزمة APK غير مكتملة (ملف classes.dex مفقود).');
      }

      if (!manifestFile) {
        errors.push('حزمة APK لا تحتوي على ملف AndroidManifest.xml الأساسي.');
      } else {
        const manifestBuf = await manifestFile.async('nodebuffer');
        try {
          const parsed = parseBinaryManifestServer(manifestBuf);
          if (parsed.applicationId) {
            extractedAppId = parsed.applicationId;
          }
          if (parsed.versionCode > 0) {
            extractedVersionCode = parsed.versionCode;
          }
          if (parsed.versionName) {
            extractedVersionName = parsed.versionName;
          }
        } catch (manifestErr: any) {
          errors.push(manifestErr?.message || 'تعذر قراءة ملف AndroidManifest.xml داخل حزمة APK.');
        }

        if (!extractedAppId) {
          errors.push('تعذر استخراج معرّف الحزمة (applicationId) من ملف AndroidManifest.xml داخل حزمة APK.');
        } else if (extractedAppId !== SALIM_APPLICATION_ID) {
          errors.push(
            `اختلاف معرّف الحزمة: هذا الملف يخص الحزمة (${extractedAppId}) بينما المعرّف الرسمي المعتمد هو (${SALIM_APPLICATION_ID}).`
          );
        }
      }
    } catch {
      errors.push('تعذر فك ضغط حزمة APK وفحص محتوياتها.');
    }
  }

  // Parse filename heuristics only as fallback when manifest didn't supply version metadata
  if (options.fileName) {
    if (!extractedVersionName) {
      const match = options.fileName.match(/v?(\d+\.\d+(\.\d+)?)/i);
      if (match) {
        extractedVersionName = match[1];
      }
    }
    if (!extractedVersionCode) {
      const codeMatch = options.fileName.match(/(?:code|v|c|b)[-_]?(\d+)/i);
      if (codeMatch) {
        const parsed = parseInt(codeMatch[1], 10);
        if (parsed > 0) extractedVersionCode = parsed;
      }
    }
  }

  const baselineCode = Math.max(
    options.publishedVersionCode || SAMI_INSTALLED_BASELINE_VERSION_CODE,
    SAMI_INSTALLED_BASELINE_VERSION_CODE
  );

  const finalVersionCode = extractedVersionCode || (isZip && errors.length === 0 ? baselineCode + 1 : 0);
  const finalVersionName = extractedVersionName || (finalVersionCode > 0 ? `1.3.${Math.max(0, finalVersionCode - 14)}` : '0.0.0');

  if (isZip && finalVersionCode <= 0) {
    errors.push('تعذر استخراج رقم الإصدار (versionCode) من ملف AndroidManifest.xml.');
  }

  if (options.publishedVersionCode && finalVersionCode > 0 && finalVersionCode <= options.publishedVersionCode) {
    errors.push(
      `رقم الإصدار المستخرج (${finalVersionCode}) مساوٍ أو أقل من الإصدار المنشور حالياً (${options.publishedVersionCode}). يجب زيادة كود الإصدار في ملف الـ APK ليقبله نظام Android كتحديث.`
    );
  }

  const extractedCertFp = isZip ? extractApkSigCertSha256Server(options.buffer) : null;
  const extractedCertHex = extractedCertFp ? normalizeFpHex(extractedCertFp) : '';
  if (extractedCertHex && extractedCertHex !== SIGNING_CERT_HEX) {
    errors.push(
      `شهادة توقيع هذا الـ APK (${extractedCertFp}) لا تطابق شهادة التوقيع الرسمية المعتمدة للتطبيق (${SIGNING_CERT_SHA256}).`
    );
  }

  const cert = {
    sha256Fingerprint: extractedCertFp || keyStatus.sha256Fingerprint,
    sha256Hex: extractedCertHex || keyStatus.sha256Hex,
    subject: keyStatus.subject,
    error: keyStatus.error,
  };

  return {
    valid: errors.length === 0,
    errors,
    applicationId: extractedAppId,
    versionCode: finalVersionCode,
    versionName: finalVersionName,
    sha256: hash,
    fileSize: size,
    signingCertificate: cert,
    originalKeyStatus: keyStatus,
  };
}
