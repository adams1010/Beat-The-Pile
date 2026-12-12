# Phone app (`mobile/`)

Started Dec 11 2026 after the Dec 10 presentation. Main goal: **push notifications instead of emails** for students, employers and career specialists. Same accounts as the website.

## Stack
- Expo SDK 58, Expo Router (`mobile/src/app`), TypeScript. Lives in `mobile/` of this repo (shares the API, Clerk and Supabase; no second repo). `.vercelignore` keeps `mobile/` off the website.
- EAS project id `81f7147e-5d4e-47b6-821f-7ca3e4c1af0c` (`app.json` → `extra.eas.projectId`). Bundle id / package `com.beatthepile.app`. Scheme `beatthepile://`.
- Install packages with `npx expo install` (not npm add). Check with `npm run typecheck`.

## Sign-in
- `@clerk/clerk-expo` with the secure-store token cache. Publishable key comes from `GET /api/config` (same as the web), or `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`.
- Email code only (no passwords in the app). No account yet → "sign up on beatthepile.com first" (in-app sign-up is a later step).
- Native Clerk tokens have no `azp` from a browser origin; `lib/auth.js` already accepts tokens without `azp` (signature + issuer still checked).
- **Clerk dashboard:** the production instance must allow native apps (Native applications) before sign-in works in the app.
- Role = Clerk `unsafeMetadata.role` (same as `nav.js`): employer, student, anything else = career specialist (specialists and professors stay one role).

## Push notifications
- App: `src/lib/push.ts` asks permission, gets the Expo push token, `POST /api/me {action:"push_register", token, platform}`. Sign-out sends `push_unregister`.
- Server: `lib/push.js` `sendPush(uids, {title, body, url})` → Expo push service (`exp.host`), 100 per request, removes tokens Expo calls `DeviceNotRegistered`, never throws (email stays the fallback). `url` must be a path on our site.
- Table `push_tokens` (`supabase/push_tokens.sql`, RLS on, no policies). One token = one account (signing in as someone else moves it). Max 10 phones per account. Deleted with the account.
- Optional `EXPO_ACCESS_TOKEN` env (Vercel) if push security is turned on in Expo.
- Expo Go: push works on iOS Expo Go; Android needs a dev build (`eas build --profile development`).
- Nothing calls `sendPush` yet. Each email that becomes a push is wired one at a time, after Adam picks the list.

## Run it
```
cd mobile && npm install && npx expo start
```
Scan the QR with the Camera (iOS) or Expo Go (Android).
