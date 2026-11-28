# ArcTester Google Drive lesson storage setup

ArcTester uses the dedicated Google account's Google Drive for private, immutable lesson and animation packages. This is a low-volume package store, not a CDN. Drive account storage is shared with Gmail and Google Photos.

## Google Cloud Console

1. Select or create a Google Cloud project.
2. Enable **Google Drive API**.
3. Configure the OAuth consent screen. If the app is in Testing, add the dedicated second Google account as a test user.
4. Create an OAuth client ID of type **Web application**.
5. Add the exact authorized redirect URI:
   `https://arctester.onrender.com/admin/storage/google-drive/oauth/callback`
   If the API hostname changes, update both Google Cloud Console and the Render environment variable.
6. Keep the OAuth client secret private.

The connection requests `drive.file` and `drive.metadata.readonly`: file access is limited to files created/opened by ArcTester, and metadata access is used to report account quota.

## Render API environment

Set these values on the ArcTester API service:

- `GOOGLE_DRIVE_OAUTH_CLIENT_ID`: OAuth Web client ID.
- `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET`: OAuth Web client secret.
- `GOOGLE_DRIVE_REDIRECT_URI`: exact callback URL registered above.
- `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY`: generate a separate 32-byte key using `openssl rand -hex 32`; never reuse JWT/TOTP keys.
- `GOOGLE_DRIVE_ADMIN_RETURN_URL`: trusted frontend URL, e.g. `https://arctester.vercel.app/`.

Do not put these values in Vercel frontend variables, mobile builds, lesson packages, or Git. The refresh token is encrypted with AES-256-GCM before being stored in PostgreSQL.

## Connect the account

1. Deploy the API migration and backend.
2. Sign in to ArcTester as an administrator.
3. Open **Admin → System → Server monitor → Google Drive storage**.
4. Click **Connect Google Drive** and sign in to the dedicated second account.
5. Review and approve the requested permissions.
6. Return to the Server monitor; verify the account email, account quota, remaining storage and ArcTester folder usage.

The API creates a private `ArcTester Lesson Packages` folder. Lesson package uploads and student downloads use the authenticated API; no public Drive links or service-account JSON keys are used.

## Operations

- **Refresh storage** checks account quota and sums files in the ArcTester folder.
- **Disconnect account** removes the stored OAuth connection but intentionally preserves Drive files.
- Reconnecting to the same account reuses the folder and package file ID index.
- If authorization is revoked/expired, reconnect the account.
- Keep at least 1 GB free where possible for Gmail/Photos and package growth; storage exhaustion causes publishing to fail safely without moving the active lesson version pointer.
