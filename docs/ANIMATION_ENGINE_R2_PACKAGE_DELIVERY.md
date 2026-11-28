# Animation Engine — R2 package delivery milestone

> **Superseded:** Cloudflare R2 is not the selected storage provider. ArcTester has selected the user's second Google account's Google Drive storage (15 GB account quota) for static lesson packages and animation assets. See [Google Drive package delivery](ANIMATION_ENGINE_GOOGLE_DRIVE_PACKAGE_DELIVERY.md) for the current architecture and implementation gates.

Do not implement new R2 publishing or configure Cloudflare R2 credentials. PostgreSQL remains the catalog/authorization/version metadata store, and existing Supabase audio remains compatible until a tested migration is complete.
