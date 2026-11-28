import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decryptDriveRefreshToken, driveEncryptionKey, encryptDriveRefreshToken, googleDriveOAuthConfig,
} from "./googleDriveStorage.js";

afterEach(()=>{vi.unstubAllEnvs();});

describe("Google Drive OAuth secret handling",()=>{
  it("requires a 32-byte hex encryption key and round-trips refresh tokens with authenticated encryption",()=>{
    const key=Buffer.alloc(32,7);
    expect(()=>driveEncryptionKey({})).toThrow(/64 hex/);
    expect(driveEncryptionKey({GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY:key.toString("hex")})).toEqual(key);
    const encrypted=encryptDriveRefreshToken("refresh-token-private",key);
    expect(encrypted).not.toContain("refresh-token-private");
    expect(decryptDriveRefreshToken(encrypted,key)).toBe("refresh-token-private");
    const [iv,tag,data]=encrypted.split(".");
    const tampered=[iv,tag,Buffer.from(data!,"base64url").map((byte,index)=>index===0?byte^1:byte).toString("base64url")].join(".");
    expect(()=>decryptDriveRefreshToken(tampered,key)).toThrow();
  });

  it("requires complete OAuth server configuration and an HTTPS callback",()=>{
    expect(()=>googleDriveOAuthConfig({})).toThrow(/OAuth is not configured/);
    const env={GOOGLE_DRIVE_OAUTH_CLIENT_ID:"client-id",GOOGLE_DRIVE_OAUTH_CLIENT_SECRET:"server-secret",GOOGLE_DRIVE_REDIRECT_URI:"https://api.example.com/admin/storage/google-drive/oauth/callback"};
    expect(googleDriveOAuthConfig(env)).toEqual({clientId:"client-id",clientSecret:"server-secret",redirectUri:env.GOOGLE_DRIVE_REDIRECT_URI});
    expect(()=>googleDriveOAuthConfig({...env,GOOGLE_DRIVE_REDIRECT_URI:"http://api.example.com/callback"})).toThrow(/HTTPS/);
  });
});
