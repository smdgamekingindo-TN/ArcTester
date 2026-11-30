import express, { Router } from "express";
import { AppError } from "./errors.js";
import type { PrismaClient } from "@prisma/client";
import { requireAdmin, requireAuth, type AuthedRequest } from "./auth.js";
import { getDriveAccessToken } from "./googleDriveStorage.js";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const WORKSPACE_NAME = "ArcTester Admin Files";
type DriveFile = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; parents?: string[]; webViewLink?: string; trashed?: boolean };
async function driveJson<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(DRIVE_API + path, { ...init, headers: { authorization: "Bearer " + token, accept: "application/json", ...init.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = (body as { error?: { message?: string } }).error?.message;
    throw new AppError(response.status === 404 ? 404 : response.status === 403 ? 403 : response.status >= 400 && response.status < 500 ? 400 : 502, typeof message === "string" ? message : "Google Drive request failed.");
  }
  return body as T;
}
async function workspaceRoot(token: string): Promise<string> {
  const q = "name='" + WORKSPACE_NAME + "' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false";
  const result = await driveJson<{ files: DriveFile[] }>(token, "/files?" + new URLSearchParams({ q, pageSize: "10", fields: "files(id,name,mimeType)" }));
  if (result.files?.[0]?.id) return result.files[0].id;
  const folder = await driveJson<DriveFile>(token, "/files?fields=id,name,mimeType", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: WORKSPACE_NAME, mimeType: "application/vnd.google-apps.folder", parents: ["root"], description: "ArcTester admin file workspace; separate from lesson packages." }) });
  if (!folder.id) throw new Error("Google Drive did not create the admin files folder.");
  return folder.id;
}
async function assertWorkspaceFolder(token: string, rootId: string, folderId: string): Promise<void> {
  let current = folderId;
  for (let depth = 0; depth < 30; depth++) {
    if (current === rootId) return;
    const file = await driveJson<DriveFile>(token, "/files/" + encodeURIComponent(current) + "?fields=id,mimeType,parents,trashed");
    if (file.mimeType !== "application/vnd.google-apps.folder") throw new AppError(403, "Choose a folder in the ArcTester file workspace.");
    current = file.parents?.[0] ?? "";
    if (!current) break;
  }
  throw new AppError(403, "That folder is outside the ArcTester admin file workspace.");
}
function validName(name: unknown): name is string {
  return typeof name === "string" && name.trim().length > 0 && name.trim().length <= 180 && !/[\\/\\\\]/.test(name.trim());
}

export function folderMoveWouldCreateCycle(sourceFolderId: string, destinationAncestors: string[]): boolean {
  return destinationAncestors.includes(sourceFolderId);
}

async function assertSafeMoveDestination(token: string, rootId: string, sourceId: string, sourceMimeType: string, destinationId: string): Promise<void> {
  if (sourceMimeType !== "application/vnd.google-apps.folder") return;
  let current = destinationId;
  const ancestors: string[] = [];
  for (let depth = 0; depth < 30; depth++) {
    ancestors.push(current);
    if (folderMoveWouldCreateCycle(sourceId, ancestors)) throw new AppError(400, "A folder cannot be moved into itself or one of its subfolders.");
    if (current === rootId) return;
    const folder = await driveJson<DriveFile>(token, "/files/" + encodeURIComponent(current) + "?fields=id,mimeType,parents,trashed");
    if (folder.mimeType !== "application/vnd.google-apps.folder" || folder.trashed) throw new AppError(403, "Choose an active folder in the ArcTester file workspace.");
    current = folder.parents?.[0] ?? "";
    if (!current) break;
  }
  throw new AppError(403, "That destination is outside the ArcTester admin file workspace.");
}
export function adminDriveFilesRouter(db: PrismaClient): Router {
  const router = Router();
  router.use("/admin/drive-files", requireAuth, requireAdmin(db));
  router.get("/admin/drive-files", async (req: AuthedRequest, res, next) => {
    try {
      const { accessToken } = await getDriveAccessToken(db);
      const rootId = await workspaceRoot(accessToken);
      const parentId = typeof req.query.parentId === "string" && req.query.parentId ? req.query.parentId : rootId;
      await assertWorkspaceFolder(accessToken, rootId, parentId);
      const params = new URLSearchParams({ q: "'" + parentId + "' in parents and trashed=false", pageSize: "1000", orderBy: "folder,name", fields: "files(id,name,mimeType,size,modifiedTime,parents,webViewLink)" });
      const result = await driveJson<{ files: DriveFile[] }>(accessToken, "/files?" + params);
      return res.json({ rootId, parentId, files: (result.files ?? []).map(file => ({ ...file, size: Number(file.size ?? 0) })) });
    } catch (error) { return next(error); }
  });
  router.post("/admin/drive-files/upload", express.raw({ type: "application/octet-stream", limit: "100mb" }), async (req: AuthedRequest, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.byteLength === 0) return res.status(400).json({ error: "Choose a non-empty file to upload." });
      const name = typeof req.query.name === "string" ? req.query.name : "";
      const requestedMime = typeof req.query.mimeType === "string" ? req.query.mimeType : "";
      const mimeType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(requestedMime) ? requestedMime : "application/octet-stream";
      const parentId = typeof req.query.parentId === "string" ? req.query.parentId : "";
      if (!validName(name)) return res.status(400).json({ error: "Enter a valid file name (max 180 characters)." });
      const { accessToken } = await getDriveAccessToken(db);
      const rootId = await workspaceRoot(accessToken);
      const parent = parentId || rootId;
      await assertWorkspaceFolder(accessToken, rootId, parent);
      const metadata = { name: name.trim(), mimeType, parents: [parent], description: "Uploaded in ArcTester Admin File Manager" };
      const session = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,parents,size,modifiedTime,webViewLink", { method: "POST", headers: { authorization: "Bearer " + accessToken, "content-type": "application/json", "x-upload-content-type": mimeType, "x-upload-content-length": String(req.body.byteLength) }, body: JSON.stringify(metadata) });
      if (!session.ok) throw new AppError(session.status === 403 ? 403 : 502, "Google Drive could not start the upload.");
      const sessionUrl = session.headers.get("location");
      if (!sessionUrl) throw new AppError(502, "Google Drive did not return an upload session.");
      const uploadUrl = new URL(sessionUrl);
      if (uploadUrl.origin !== "https://www.googleapis.com" || !uploadUrl.pathname.startsWith("/upload/drive/v3/files")) throw new AppError(502, "Google Drive returned an invalid upload session.");
      const response = await fetch(sessionUrl, { method: "PUT", headers: { authorization: "Bearer " + accessToken, "content-type": mimeType, "content-length": String(req.body.byteLength) }, body: req.body as unknown as BodyInit });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new AppError(response.status === 403 ? 403 : 502, "Google Drive could not upload this file.");
      return res.status(201).json({ file: payload });
    } catch (error) { return next(error); }
  });
  router.post("/admin/drive-files", async (req: AuthedRequest, res, next) => {
    try {
      const { accessToken } = await getDriveAccessToken(db);
      const rootId = await workspaceRoot(accessToken);
      const { name, parentId, kind, content } = req.body as { name?: unknown; parentId?: unknown; kind?: unknown; content?: unknown };
      if (!validName(name)) return res.status(400).json({ error: "Enter a valid file or folder name (max 180 characters)." });
      const parent = typeof parentId === "string" && parentId ? parentId : rootId;
      await assertWorkspaceFolder(accessToken, rootId, parent);
      if (kind !== "folder" && kind !== "text") return res.status(400).json({ error: "Choose folder or text file." });
      const mimeType = kind === "folder" ? "application/vnd.google-apps.folder" : "text/plain";
      const metadata = { name: name.trim(), mimeType, parents: [parent], description: "Created in ArcTester Admin File Manager" };
      let file: DriveFile;
      if (kind === "folder") file = await driveJson<DriveFile>(accessToken, "/files?fields=id,name,mimeType,parents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(metadata) });
      else {
        const boundary = "arcfile_" + Math.random().toString(36).slice(2);
        const body = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(metadata) + "\r\n--" + boundary + "\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n" + (typeof content === "string" ? content : "") + "\r\n--" + boundary + "--";
        const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,parents", { method: "POST", headers: { authorization: "Bearer " + accessToken, "content-type": "multipart/related; boundary=" + boundary }, body });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error("Google Drive could not create the file.");
        file = payload as DriveFile;
      }
      return res.status(201).json({ file });
    } catch (error) { return next(error); }
  });
  router.patch("/admin/drive-files/:id", async (req: AuthedRequest, res, next) => {
    try {
      const { accessToken } = await getDriveAccessToken(db);
      const rootId = await workspaceRoot(accessToken);
      const id = req.params.id;
      const current = await driveJson<DriveFile>(accessToken, "/files/" + encodeURIComponent(id) + "?fields=id,name,mimeType,parents");
      if (!current.parents?.[0]) throw new AppError(403, "File is not in the admin workspace.");
      await assertWorkspaceFolder(accessToken, rootId, current.parents[0]);
      const { name, content, parentId } = req.body as { name?: unknown; content?: unknown; parentId?: unknown };
      if (parentId !== undefined) {
        if (typeof parentId !== "string" || (name !== undefined || content !== undefined)) return res.status(400).json({ error: "Move must be a separate operation with a valid destination folder." });
        const destinationId = parentId || rootId;
        await assertWorkspaceFolder(accessToken, rootId, destinationId);
        await assertSafeMoveDestination(accessToken, rootId, id, current.mimeType, destinationId);
        const currentParent = current.parents[0];
        if (currentParent === destinationId) return res.json({ file: current });
        const params = new URLSearchParams({ addParents: destinationId, removeParents: currentParent, fields: "id,name,mimeType,parents,size,modifiedTime,webViewLink" });
        const file = await driveJson<DriveFile>(accessToken, "/files/" + encodeURIComponent(id) + "?" + params, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({}) });
        return res.json({ file });
      }
      if (name !== undefined && !validName(name)) return res.status(400).json({ error: "Enter a valid name (max 180 characters)." });
      if (name !== undefined && typeof content === "string") return res.status(400).json({ error: "Rename and save are separate operations." });
      if (name !== undefined) {
        const file = await driveJson<DriveFile>(accessToken, "/files/" + encodeURIComponent(id) + "?fields=id,name,mimeType,parents", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim() }) });
        return res.json({ file });
      }
      if (typeof content !== "string") return res.status(400).json({ error: "Text content is required." });
      if (current.mimeType.startsWith("application/vnd.google-apps.") || current.mimeType.startsWith("audio/") || current.mimeType.startsWith("video/")) return res.status(415).json({ error: "This file type cannot be edited as text." });
      const response = await fetch("https://www.googleapis.com/upload/drive/v3/files/" + encodeURIComponent(id) + "?uploadType=media", { method: "PATCH", headers: { authorization: "Bearer " + accessToken, "content-type": "text/plain; charset=UTF-8" }, body: content });
      if (!response.ok) throw new Error("Google Drive could not save this file.");
      return res.json({ ok: true });
    } catch (error) { return next(error); }
  });
  router.delete("/admin/drive-files/:id", async (req: AuthedRequest, res, next) => {
    try {
      const { accessToken } = await getDriveAccessToken(db);
      const rootId = await workspaceRoot(accessToken);
      const id = req.params.id;
      const current = await driveJson<DriveFile>(accessToken, "/files/" + encodeURIComponent(id) + "?fields=id,name,mimeType,parents");
      if (!current.parents?.[0]) throw new AppError(403, "File is not in the admin workspace.");
      await assertWorkspaceFolder(accessToken, rootId, current.parents[0]);
      await driveJson<DriveFile>(accessToken, "/files/" + encodeURIComponent(id) + "?fields=id,name,trashed", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trashed: true }) });
      return res.json({ ok: true });
    } catch (error) { return next(error); }
  });
  router.get("/admin/drive-files/:id/content", async (req: AuthedRequest, res, next) => {
    try {
      const { accessToken } = await getDriveAccessToken(db);
      const rootId = await workspaceRoot(accessToken);
      const id = req.params.id;
      const file = await driveJson<DriveFile>(accessToken, "/files/" + encodeURIComponent(id) + "?fields=id,name,mimeType,parents,size");
      if (!file.parents?.[0]) throw new Error("File is not in the admin workspace.");
      await assertWorkspaceFolder(accessToken, rootId, file.parents[0]);
      if (file.mimeType.startsWith("application/vnd.google-apps.") || file.mimeType.startsWith("audio/") || file.mimeType.startsWith("video/")) return res.status(415).json({ error: "This file is not a text document." });
      const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?alt=media", { headers: { authorization: "Bearer " + accessToken } });
      if (!response.ok) throw new Error("Google Drive could not read this file.");
      const declaredLength = Number(response.headers.get("content-length") ?? 0);
      if (declaredLength > 2 * 1024 * 1024) return res.status(413).json({ error: "This file is larger than the 2 MiB text editor limit." });
      const reader = response.body?.getReader();
      if (!reader) return res.json({ content: "", file });
      const chunks: Uint8Array[] = []; let total = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        if (total > 2 * 1024 * 1024) { await reader.cancel(); return res.status(413).json({ error: "This file is larger than the 2 MiB text editor limit." }); }
        chunks.push(part.value);
      }
      const content = Buffer.concat(chunks.map(chunk => Buffer.from(chunk))).toString("utf8");
      return res.json({ content, file });
    } catch (error) { return next(error); }
  });
  router.get("/admin/drive-files/:id/media", async (req: AuthedRequest, res, next) => {
    try {
      const { accessToken } = await getDriveAccessToken(db);
      const rootId = await workspaceRoot(accessToken);
      const id = req.params.id;
      const file = await driveJson<DriveFile>(accessToken, "/files/" + encodeURIComponent(id) + "?fields=id,name,mimeType,parents,size");
      if (!file.parents?.[0]) throw new Error("File is not in the admin workspace.");
      await assertWorkspaceFolder(accessToken, rootId, file.parents[0]);
      if (!file.mimeType.startsWith("audio/") && !file.mimeType.startsWith("video/")) return res.status(415).json({ error: "Only audio and video files can be streamed here." });
      const headers: Record<string, string> = { authorization: "Bearer " + accessToken };
      if (typeof req.headers.range === "string") headers.range = req.headers.range;
      const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?alt=media", { headers });
      if (!response.ok && response.status !== 206) return res.status(response.status).json({ error: "Google Drive could not stream this media." });
      res.status(response.status);
      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Content-Disposition", "inline; filename*=UTF-8''" + encodeURIComponent(file.name));
      if (response.headers.get("content-range")) res.setHeader("Content-Range", response.headers.get("content-range")!);
      if (response.headers.get("content-length")) res.setHeader("Content-Length", response.headers.get("content-length")!);
      if (!response.body) return res.end();
      return response.body.pipeTo(new WritableStream({ async write(chunk: Uint8Array) { if (!res.write(Buffer.from(chunk))) await new Promise<void>(resolve => res.once("drain", resolve)); }, close() { res.end(); }, abort() { res.end(); } }));
    } catch (error) { return next(error); }
  });
  return router;
}
