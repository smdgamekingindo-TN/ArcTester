import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { requireAdmin, requireAuth, type AuthedRequest } from "./auth.js";
import {
  clearGoogleDriveAccessTokenCache, createDriveConnection, driveEncryptionKey, ensureGoogleDriveAppFolder, getGoogleDriveStorageReport,
  googleDriveOAuthConfig,
} from "./googleDriveStorage.js";

const GOOGLE_TOKEN_URL="https://oauth2.googleapis.com/token";
const GOOGLE_ABOUT_URL="https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";
function sha256(value:string):string{return createHash("sha256").update(value).digest("hex");}
function adminReturnUrl(success:boolean,error?:string):string|null{
  const configured=process.env.GOOGLE_DRIVE_ADMIN_RETURN_URL?.trim()??"";
  if(!configured)return null;
  try{
    const url=new URL(configured);
    if(url.protocol!=="https:"&&url.hostname!=="localhost")return null;
    url.searchParams.set("adminTab","system-monitor");
    if(success)url.searchParams.set("driveConnected","1");
    else url.searchParams.set("driveConnectError",error??"connection_failed");
    return url.toString();
  }catch{return null;}
}
function redirectOrPage(res:import("express").Response,success:boolean,error?:string){
  const url=adminReturnUrl(success,error);
  if(url)return res.redirect(303,url);
  res.status(success?200:400).type("html").send(success
    ? "<!doctype html><title>Google Drive connected</title><p>Google Drive is connected. Return to ArcTester Admin → Server monitor.</p>"
    : "<!doctype html><title>Google Drive connection</title><p>Google Drive connection could not be completed. Return to ArcTester Admin → Server monitor and review the connection status.</p>");
}
export function googleDriveStorageRouter(db:PrismaClient):Router{
  const router=Router();
  router.get("/admin/storage/google-drive",requireAuth,requireAdmin(db),async(_req,res,next)=>{
    try{return res.json(await getGoogleDriveStorageReport(db));}catch(error){next(error);}
  });
  router.post("/admin/storage/google-drive/connect",requireAuth,requireAdmin(db),async(req:AuthedRequest,res,next)=>{
    try{
      const cfg=googleDriveOAuthConfig();
      driveEncryptionKey();
      await db.googleDriveOAuthState.deleteMany({where:{expiresAt:{lt:new Date()}}});
      const state=randomBytes(32).toString("base64url");
      await db.googleDriveOAuthState.create({data:{stateHash:sha256(state),adminId:req.user!.id,expiresAt:new Date(Date.now()+10*60_000)}});
      const url=new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.searchParams.set("client_id",cfg.clientId);
      url.searchParams.set("redirect_uri",cfg.redirectUri);
      url.searchParams.set("response_type","code");
      url.searchParams.set("scope","https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.metadata.readonly");
      url.searchParams.set("access_type","offline");
      url.searchParams.set("prompt","consent");
      url.searchParams.set("include_granted_scopes","true");
      url.searchParams.set("state",state);
      return res.json({ok:true,authorizationUrl:url.toString()});
    }catch(error){return res.status(503).json({error:error instanceof Error?error.message:"Google Drive OAuth is not configured."});}
  });
  router.get("/admin/storage/google-drive/oauth/callback",async(req,res,next)=>{
    const state=typeof req.query.state==="string"?req.query.state:"";
    const code=typeof req.query.code==="string"?req.query.code:"";
    const oauthError=typeof req.query.error==="string"?req.query.error:"";
    if(!state||state.length>256||oauthError||!code)return redirectOrPage(res,false,"oauth_denied");
    try{
      const stateHash=sha256(state);
      const saved=await db.googleDriveOAuthState.findUnique({where:{stateHash}});
      if(!saved||saved.expiresAt.getTime()<Date.now())return redirectOrPage(res,false,"state_expired");
      const consumed=await db.googleDriveOAuthState.deleteMany({where:{stateHash,expiresAt:{gt:new Date()}}});
      if(consumed.count!==1)return redirectOrPage(res,false,"state_reused");
      const admin=await db.user.findUnique({where:{id:saved.adminId},select:{id:true,role:true}});
      if(admin?.role!=="ADMIN")return redirectOrPage(res,false,"admin_revoked");
      const cfg=googleDriveOAuthConfig();
      const tokenResponse=await fetch(GOOGLE_TOKEN_URL,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:cfg.clientId,client_secret:cfg.clientSecret,redirect_uri:cfg.redirectUri,grant_type:"authorization_code"})});
      const token=await tokenResponse.json().catch(()=>({})) as {access_token?:string;refresh_token?:string;error?:string};
      if(!tokenResponse.ok||!token.access_token||!token.refresh_token)return redirectOrPage(res,false,"token_exchange_failed");
      const aboutResponse=await fetch(GOOGLE_ABOUT_URL,{headers:{authorization:"Bearer "+token.access_token}});
      const about=await aboutResponse.json().catch(()=>({})) as {user?:{emailAddress?:string}};
      if(!aboutResponse.ok||!about.user?.emailAddress)return redirectOrPage(res,false,"account_lookup_failed");
      const folderId=await ensureGoogleDriveAppFolder(token.access_token);
      await createDriveConnection(db,about.user.emailAddress,token.refresh_token,folderId,admin.id);
      return redirectOrPage(res,true);
    }catch(error){next(error);}
  });
  router.delete("/admin/storage/google-drive",requireAuth,requireAdmin(db),async(_req,res,next)=>{
    try{
      await db.googleDriveConnection.updateMany({where:{id:"primary"},data:{refreshTokenEncrypted:null,lastCheckedAt:new Date(),lastError:null}});
      clearGoogleDriveAccessTokenCache();
      return res.json({ok:true,connected:false,filesPreserved:true});
    }catch(error){next(error);}
  });
  return router;
}
