import { createHash, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

export type DriveObjectMetadata = { key: string; sizeBytes: number; etag: string | null; contentType: string | null; sha256: string | null };
export class GoogleDriveStorageError extends Error {
  constructor(message: string, readonly statusCode: number, readonly operation: "put" | "get" | "head") {
    super(message); this.name = "GoogleDriveStorageError";
  }
}
type DriveConnection = { id: string; accountEmail: string; refreshTokenEncrypted: string | null; folderId: string; connectedAt: Date; lastCheckedAt: Date | null; lastError: string | null };
type DriveFile = { id: string; name?: string; size?: string; mimeType?: string; md5Checksum?: string; appProperties?: Record<string,string>; parents?: string[] };
type DriveAbout = { user?: { emailAddress?: string }; storageQuota?: { limit?: string; usage?: string; usageInDrive?: string; usageInDriveTrash?: string } };
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const APP_FOLDER_NAME = "ArcTester Lesson Packages";
const tokenCache = new Map<string,{ token:string; expiresAt:number }>();

export function driveEncryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const value = env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY?.trim() ?? "";
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error("GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters.");
  return Buffer.from(value,"hex");
}
export function encryptDriveRefreshToken(token: string, key = driveEncryptionKey()): string {
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",key,iv), encrypted=Buffer.concat([cipher.update(token,"utf8"),cipher.final()]);
  return [iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),encrypted.toString("base64url")].join(".");
}
export function decryptDriveRefreshToken(value: string, key = driveEncryptionKey()): string {
  const [iv,tag,data]=value.split(".");
  if(!iv||!tag||!data)throw new Error("Stored Google Drive credential is invalid.");
  const decipher=createDecipheriv("aes-256-gcm",key,Buffer.from(iv,"base64url"));decipher.setAuthTag(Buffer.from(tag,"base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data,"base64url")),decipher.final()]).toString("utf8");
}
export function googleDriveOAuthConfig(env: NodeJS.ProcessEnv = process.env) {
  const clientId=env.GOOGLE_DRIVE_OAUTH_CLIENT_ID?.trim()??"",clientSecret=env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET?.trim()??"",redirectUri=env.GOOGLE_DRIVE_REDIRECT_URI?.trim()??"";
  if(!clientId||!clientSecret||!redirectUri)throw new Error("Google Drive OAuth is not configured. Set GOOGLE_DRIVE_OAUTH_CLIENT_ID, GOOGLE_DRIVE_OAUTH_CLIENT_SECRET and GOOGLE_DRIVE_REDIRECT_URI.");
  const parsed=new URL(redirectUri);if(parsed.protocol!=="https:"&&parsed.hostname!=="localhost")throw new Error("GOOGLE_DRIVE_REDIRECT_URI must use HTTPS.");
  return {clientId,clientSecret,redirectUri};
}
function hash(value:string|Uint8Array):string{return createHash("sha256").update(value).digest("hex");}
function metadata(file:DriveFile,key:string):DriveObjectMetadata{return {key,sizeBytes:Number(file.size??0),etag:file.md5Checksum??null,contentType:file.mimeType??null,sha256:file.appProperties?.arcSha256??null};}
async function readJson<T>(response:Response):Promise<T>{
  const body=await response.json().catch(()=>({}));
  if(!response.ok){const message=(body as {error?:{message?:string}})?.error?.message;throw new GoogleDriveStorageError(typeof message==="string"?"Google Drive API request failed: "+message:"Google Drive API request failed.",response.status,"get");}
  return body as T;
}
async function driveRequest<T>(accessToken:string,path:string,init:RequestInit={}):Promise<T>{
  const response=await fetch(DRIVE_API+path,{...init,headers:{authorization:"Bearer "+accessToken,accept:"application/json",...init.headers}});
  return readJson<T>(response);
}
async function exchangeRefreshToken(connection:DriveConnection):Promise<string>{
  if(!connection.refreshTokenEncrypted)throw new GoogleDriveStorageError("Google Drive is disconnected. Reconnect the account.",503,"get");
  const cached=tokenCache.get(connection.id);if(cached&&cached.expiresAt>Date.now()+60_000)return cached.token;
  const cfg=googleDriveOAuthConfig();
  const refreshToken=decryptDriveRefreshToken(connection.refreshTokenEncrypted);
  const response=await fetch(TOKEN_URL,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.clientSecret,refresh_token:refreshToken,grant_type:"refresh_token"})});
  const payload=await response.json().catch(()=>({})) as {access_token?:string;expires_in?:number;error?:string};
  if(!response.ok||!payload.access_token)throw new GoogleDriveStorageError("Google Drive authorization expired or was revoked. Reconnect the account.",401,"get");
  tokenCache.set(connection.id,{token:payload.access_token,expiresAt:Date.now()+Math.max(60,payload.expires_in??3600)*1000});
  return payload.access_token;
}
export async function ensureGoogleDriveAppFolder(accessToken:string):Promise<string>{
  const q="name='"+APP_FOLDER_NAME.replace(/'/g,"\\'")+"' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false";
  const found=await driveRequest<{files:DriveFile[]}>(accessToken,"/files?"+new URLSearchParams({q,spaces:"drive",pageSize:"20",fields:"files(id,name,mimeType,parents)"}));
  if(found.files?.[0]?.id)return found.files[0].id;
  const created=await driveRequest<DriveFile>(accessToken,"/files?fields=id,name,mimeType",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:APP_FOLDER_NAME,mimeType:"application/vnd.google-apps.folder",parents:["root"],description:"Private ArcTester immutable lesson and animation packages"})});
  if(!created.id)throw new Error("Google Drive did not return the ArcTester storage folder ID.");
  return created.id;
}
export function clearGoogleDriveAccessTokenCache():void{tokenCache.delete("primary");}
export async function getDriveConnection(db:PrismaClient):Promise<DriveConnection|null>{
  return db.googleDriveConnection.findUnique({where:{id:"primary"}});
}
export async function createDriveConnection(db:PrismaClient,accountEmail:string,refreshToken:string,folderId:string,adminId:number):Promise<void>{
  const encrypted=encryptDriveRefreshToken(refreshToken);
  await db.googleDriveConnection.upsert({where:{id:"primary"},create:{id:"primary",accountEmail,refreshTokenEncrypted:encrypted,folderId,connectedAt:new Date(),createdById:adminId},update:{accountEmail,refreshTokenEncrypted:encrypted,folderId,connectedAt:new Date(),lastCheckedAt:null,lastError:null,createdById:adminId}});
  tokenCache.delete("primary");
}
export async function getDriveAccessToken(db:PrismaClient):Promise<{connection:DriveConnection;accessToken:string}>{
  const connection=await getDriveConnection(db);if(!connection)throw new GoogleDriveStorageError("Google Drive is not connected.",503,"get");
  return {connection,accessToken:await exchangeRefreshToken(connection)};
}
export async function getGoogleDriveStorageReport(db:PrismaClient){
  const connection=await getDriveConnection(db);
  if(!connection)return {configured:hasOAuthEnv(),connected:false,accountEmail:null,folderName:APP_FOLDER_NAME,quotaBytes:null,usedBytes:null,availableBytes:null,folderUsedBytes:0,packageFileCount:0,lastCheckedAt:null,lastError:null};
  if(!connection.refreshTokenEncrypted){const aggregate=await db.googleDriveObject.aggregate({where:{connectionId:"primary"},_sum:{sizeBytes:true},_count:{_all:true}});return {configured:hasOAuthEnv(),connected:false,accountEmail:connection.accountEmail,folderName:APP_FOLDER_NAME,quotaBytes:null,usedBytes:null,availableBytes:null,folderUsedBytes:Number(aggregate._sum.sizeBytes??0),packageFileCount:aggregate._count._all,lastCheckedAt:connection.lastCheckedAt?.toISOString()??null,lastError:connection.lastError};}
  try{
    const {accessToken}=await getDriveAccessToken(db);
    const about=await driveRequest<DriveAbout>(accessToken,"/about?fields=user(emailAddress),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)");
    let folderUsedBytes=0,packageFileCount=0,pageToken:string|undefined;
    do{
      const params=new URLSearchParams({q:"'"+connection.folderId+"' in parents and trashed=false",spaces:"drive",pageSize:"1000",fields:"nextPageToken,files(id,size,mimeType)"});
      if(pageToken)params.set("pageToken",pageToken);
      const page=await driveRequest<{files:DriveFile[];nextPageToken?:string}>(accessToken,"/files?"+params);
      for(const file of page.files??[]){folderUsedBytes+=Number(file.size??0);packageFileCount++;}
      pageToken=page.nextPageToken;
    }while(pageToken);
    const quota=about.storageQuota??{},quotaBytes=quota.limit!==undefined?Number(quota.limit):null,usedBytes=quota.usage!==undefined?Number(quota.usage):null;
    await db.googleDriveConnection.update({where:{id:"primary"},data:{lastCheckedAt:new Date(),lastError:null,accountEmail:about.user?.emailAddress??connection.accountEmail}});
    return {configured:true,connected:true,accountEmail:about.user?.emailAddress??connection.accountEmail,folderName:APP_FOLDER_NAME,quotaBytes,usedBytes,availableBytes:quotaBytes===null||usedBytes===null?null:Math.max(0,quotaBytes-usedBytes),folderUsedBytes,packageFileCount,lastCheckedAt:new Date().toISOString(),lastError:null};
  }catch(error){
    const safe=error instanceof GoogleDriveStorageError&&error.statusCode===401?"Authorization expired or revoked. Reconnect Google Drive.":"Google Drive storage check failed. Check the API connection and quota.";
    await db.googleDriveConnection.update({where:{id:"primary"},data:{lastCheckedAt:new Date(),lastError:safe}}).catch(()=>undefined);
    return {configured:hasOAuthEnv(),connected:hasOAuthEnv()&&!(error instanceof GoogleDriveStorageError&&error.statusCode===401),accountEmail:connection.accountEmail,folderName:APP_FOLDER_NAME,quotaBytes:null,usedBytes:null,availableBytes:null,folderUsedBytes:0,packageFileCount:0,lastCheckedAt:new Date().toISOString(),lastError:safe};
  }
}
function hasOAuthEnv():boolean{return Boolean(process.env.GOOGLE_DRIVE_OAUTH_CLIENT_ID?.trim()&&process.env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET?.trim()&&process.env.GOOGLE_DRIVE_REDIRECT_URI?.trim()&&/^[a-f0-9]{64}$/i.test(process.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY??""));}
export class GoogleDriveObjectStorage{
  constructor(private readonly db:PrismaClient){}
  private async access(){return getDriveAccessToken(this.db);}
  async putObject(key:string,bytes:Uint8Array,contentType:string):Promise<DriveObjectMetadata>{
    const existing=await this.headObject(key).catch(error=>{if(error instanceof GoogleDriveStorageError&&error.statusCode===404)return null;throw error;});
    const sha=hash(Buffer.from(bytes));
    if(existing){if(existing.sizeBytes!==bytes.byteLength||existing.sha256!==sha)throw new GoogleDriveStorageError("Immutable lesson package file already exists with mismatched content.",409,"put");return existing;}
    const {connection,accessToken}=await this.access(),keyHash=hash(key);
    // Recover a completed Drive upload if the process stopped before indexing its file ID in PostgreSQL.
    const query="'"+connection.folderId+"' in parents and appProperties has { key='arcKeyHash' and value='"+keyHash+"' } and trashed=false";
    const recovered=await driveRequest<{files:DriveFile[]}>(accessToken,"/files?"+new URLSearchParams({q:query,pageSize:"10",fields:"files(id,name,size,mimeType,md5Checksum,appProperties)"}));
    const orphan=recovered.files?.[0];
    if(orphan?.id){
      if(Number(orphan.size??0)!==bytes.byteLength||orphan.appProperties?.arcSha256!==sha)throw new GoogleDriveStorageError("An existing immutable Drive file has mismatched content.",409,"put");
      await this.db.googleDriveObject.create({data:{objectKey:key,fileId:orphan.id,sha256:sha,sizeBytes:BigInt(bytes.byteLength),mimeType:contentType}});
      return metadata({...orphan,size:String(bytes.byteLength),mimeType:contentType,appProperties:{arcSha256:sha}},key);
    }
    const boundary="arcdrive_"+randomBytes(18).toString("hex");
    const fileName=keyHash.slice(0,40)+"_"+sha.slice(0,12);
    const metadataBody=JSON.stringify({name:fileName,mimeType:contentType,parents:[connection.folderId],appProperties:{arcKeyHash:keyHash,arcSha256:sha},description:"ArcTester immutable lesson package object"});
    const prefix=Buffer.from("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+metadataBody+"\r\n--"+boundary+"\r\nContent-Type: "+contentType+"\r\n\r\n");
    const suffix=Buffer.from("\r\n--"+boundary+"--");
    const body=Buffer.concat([prefix,Buffer.from(bytes),suffix]);
    const response=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,mimeType,md5Checksum,appProperties",{method:"POST",headers:{authorization:"Bearer "+accessToken,"content-type":"multipart/related; boundary="+boundary},body:new Uint8Array(body)});
    const file=await readJson<DriveFile>(response);
    if(!file.id)throw new GoogleDriveStorageError("Google Drive upload returned no file ID.",502,"put");
    try{await this.db.googleDriveObject.create({data:{objectKey:key,fileId:file.id,sha256:sha,sizeBytes:BigInt(bytes.byteLength),mimeType:contentType}});}
    catch(error){await driveRequest(accessToken,"/files/"+encodeURIComponent(file.id),{method:"DELETE"}).catch(()=>undefined);throw error;}
    return metadata({...file,size:String(bytes.byteLength),mimeType:contentType,appProperties:{arcSha256:sha}},key);
  }
  async headObject(key:string):Promise<DriveObjectMetadata>{
    const row=await this.db.googleDriveObject.findUnique({where:{objectKey:key}});
    if(!row)throw new GoogleDriveStorageError("Google Drive package file was not found.",404,"head");
    const {accessToken}=await this.access();
    const file=await driveRequest<DriveFile>(accessToken,"/files/"+encodeURIComponent(row.fileId)+"?fields=id,name,size,mimeType,md5Checksum,appProperties");
    if(Number(file.size??0)!==Number(row.sizeBytes)||file.appProperties?.arcSha256!==row.sha256)throw new GoogleDriveStorageError("Google Drive package file failed its integrity metadata check.",409,"head");
    return {key,sizeBytes:Number(row.sizeBytes),etag:file.md5Checksum??null,contentType:row.mimeType,sha256:row.sha256};
  }
  async getObject(key:string):Promise<{bytes:Uint8Array;metadata:DriveObjectMetadata}>{
    const row=await this.db.googleDriveObject.findUnique({where:{objectKey:key}});
    if(!row)throw new GoogleDriveStorageError("Google Drive package file was not found.",404,"get");
    const {accessToken}=await this.access();
    const response=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(row.fileId)+"?alt=media",{headers:{authorization:"Bearer "+accessToken}});
    if(!response.ok)throw new GoogleDriveStorageError("Google Drive package file could not be downloaded.",response.status,"get");
    const bytes=new Uint8Array(await response.arrayBuffer());
    const sha=hash(Buffer.from(bytes));
    if(bytes.byteLength!==Number(row.sizeBytes)||sha!==row.sha256)throw new GoogleDriveStorageError("Google Drive package file failed its checksum verification.",409,"get");
    return {bytes,metadata:{key,sizeBytes:bytes.byteLength,etag:null,contentType:row.mimeType,sha256:sha}};
  }
}
