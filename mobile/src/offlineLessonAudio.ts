import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import type { PublishedLesson, PublishedLessonAudioAsset } from "./lessonPlayer";

const MAX_AUDIO_ASSET_BYTES = 15 * 1024 * 1024;
const MAX_LESSON_AUDIO_BYTES = 60 * 1024 * 1024;
const AUDIO_DIRECTORY = "arctester-offline-audio/";

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const hasB = index + 1 < bytes.length;
    const hasC = index + 2 < bytes.length;
    const b = hasB ? bytes[index + 1] : 0;
    const c = hasC ? bytes[index + 2] : 0;
    output += alphabet[a >> 2];
    output += alphabet[((a & 3) << 4) | (b >> 4)];
    output += hasB ? alphabet[((b & 15) << 2) | (c >> 6)] : "=";
    output += hasC ? alphabet[c & 63] : "=";
  }
  return output;
}

function safeSegment(value: string): string {
  return encodeURIComponent(value).replace(/%/g, "_");
}

function safeAccountSegment(value: string): string {
  // Hex-encode Unicode code points without lossy substitutions. Replacing
  // percent signs with underscores can make distinct IDs such as "a/b" and
  // "a_2Fb" resolve to the same directory.
  return Array.from(value, (character) => character.codePointAt(0)!.toString(16)).join("-");
}

function audioUrl(apiBaseUrl: string, lesson: PublishedLesson, asset: PublishedLessonAudioAsset): string {
  if (!lesson.package?.versionId) throw new Error("The lesson has no immutable audio package.");
  return apiBaseUrl.replace(/\/+$/, "") +
    "/lessons/" + encodeURIComponent(lesson.id) +
    "/versions/" + encodeURIComponent(lesson.package.versionId) +
    "/objects/" + encodeURIComponent(asset.assetId);
}

export async function cacheLessonAudioAssets(
  lesson: PublishedLesson,
  apiBaseUrl: string,
  authToken: string,
  accountId: string,
): Promise<PublishedLessonAudioAsset[]> {
  const assets = lesson.package?.audioAssets ?? [];
  if (assets.length === 0) return [];
  if (!accountId.trim()) throw new Error("A signed-in account is required to cache lesson narration.");
  if (!FileSystem.documentDirectory) throw new Error("Local storage is unavailable on this device.");
  if (assets.length > 500) throw new Error("This lesson contains too many narration assets.");

  const assetIds = new Set<string>();
  const sceneIds = new Set<string>();
  const supportedMimeTypes = new Set(["audio/mpeg", "audio/mp4", "audio/aac", "audio/wav", "audio/ogg", "audio/webm"]);
  for (const asset of assets) {
    if (
      typeof asset.assetId !== "string" || !asset.assetId.trim() ||
      typeof asset.sceneId !== "string" || !/^scene_\d+$/.test(asset.sceneId) ||
      !supportedMimeTypes.has(asset.mimeType) ||
      typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(asset.sha256) ||
      assetIds.has(asset.assetId) || sceneIds.has(asset.sceneId)
    ) throw new Error("The lesson contains invalid or duplicate narration metadata.");
    assetIds.add(asset.assetId);
    sceneIds.add(asset.sceneId);
  }

  // Audio files are private to the account that downloaded them. Without this
  // segment, signing out and removing a lesson in another account could delete
  // a file still referenced by the first account's SQLite catalog.
  const directory = FileSystem.documentDirectory + AUDIO_DIRECTORY + safeAccountSegment(accountId) + "/";
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  const savedUris: string[] = [];
  let totalBytes = 0;

  try {
    const cached: PublishedLessonAudioAsset[] = [];
    for (const asset of assets) {
      if (!asset.assetId || !asset.sceneId || !/^[a-f0-9]{64}$/i.test(asset.sha256)) {
        throw new Error("A narration asset is missing valid integrity metadata.");
      }
      const response = await fetch(audioUrl(apiBaseUrl, lesson, asset), {
        headers: { authorization: "Bearer " + authToken },
      });
      if (!response.ok) throw new Error("Could not download narration audio (" + response.status + ").");
      const contentLength = response.headers.get("content-length");
      const declaredLength = contentLength === null ? null : Number(contentLength);
      if (declaredLength !== null && (!Number.isSafeInteger(declaredLength) || declaredLength <= 0)) {
        throw new Error("The narration server returned an invalid content length.");
      }
      if (declaredLength !== null && declaredLength > MAX_AUDIO_ASSET_BYTES) {
        throw new Error("A narration file is larger than the 15 MB offline limit.");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_AUDIO_ASSET_BYTES) {
        throw new Error("A narration file is empty or larger than the 15 MB offline limit.");
      }
      if (declaredLength !== null && declaredLength !== bytes.byteLength) {
        throw new Error("The narration download was incomplete. Try downloading the lesson again.");
      }
      totalBytes += bytes.byteLength;
      if (totalBytes > MAX_LESSON_AUDIO_BYTES) throw new Error("This lesson exceeds the 60 MB offline audio limit.");

      const digest = toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes));
      if (digest.toLowerCase() !== asset.sha256.toLowerCase()) {
        throw new Error("Narration audio integrity check failed. The file was not saved.");
      }

      const extension = asset.mimeType === "audio/mpeg" ? "mp3" : asset.mimeType === "audio/mp4" ? "m4a" : asset.mimeType === "audio/aac" ? "aac" : asset.mimeType === "audio/wav" ? "wav" : asset.mimeType === "audio/ogg" ? "ogg" : asset.mimeType === "audio/webm" ? "webm" : "bin";
      const uri = directory + safeSegment(lesson.id) + "-" + safeSegment(asset.sceneId) + "-" + asset.sha256.toLowerCase() + "." + extension;
      const existing = await FileSystem.getInfoAsync(uri);
      const encodedBytes = toBase64(bytes);
      if (existing.exists && existing.size === bytes.byteLength) {
        // Size alone cannot prove that a cached file is intact. Compare the
        // stored bytes with the checksum-verified download before reusing it.
        const existingBase64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (existingBase64 === encodedBytes) {
          cached.push({ ...asset, localUri: uri });
          continue;
        }
      }
      if (existing.exists) await FileSystem.deleteAsync(uri, { idempotent: true });
      // Track only files created by this attempt so rollback never deletes an older
      // successful download that happens to use the same content hash.
      savedUris.push(uri);
      await FileSystem.writeAsStringAsync(uri, encodedBytes, { encoding: FileSystem.EncodingType.Base64 });
      cached.push({ ...asset, localUri: uri });
    }
    return cached;
  } catch (error) {
    await Promise.all(savedUris.map((uri) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)));
    throw error;
  }
}

export async function removeLessonAudioAssets(
  lesson: PublishedLesson | null | undefined,
  retainedUris: ReadonlySet<string> = new Set(),
): Promise<void> {
  if (!lesson?.package?.audioAssets || !FileSystem.documentDirectory) return;
  const prefix = FileSystem.documentDirectory + AUDIO_DIRECTORY;
  const uris = new Set(
    lesson.package.audioAssets
      .map((asset) => asset.localUri)
      .filter((uri): uri is string => typeof uri === "string" && uri.startsWith(prefix) && !retainedUris.has(uri)),
  );
  await Promise.all([...uris].map((uri) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)));
}
