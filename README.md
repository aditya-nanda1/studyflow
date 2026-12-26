# StudyFlow

StudyFlow is a local-first Windows study tracker. Subjects, tasks, focus sessions and backups stay in the app's local SQLite database. The optional community leaderboard uses Supabase email/password accounts and shares only a display name and completed session duration when the profile is public. Notes, subjects, tasks and session details remain local.

## Development

1. Install Node.js 20 or newer, Rust stable with the MSVC target, and Visual Studio Build Tools with **Desktop development with C++**.
2. Run `npm install`.
3. Run `npm run dev` to launch the Vite UI in the Tauri desktop shell.
4. Run `npm test`, `npm run typecheck`, and `cargo test --manifest-path src-tauri/Cargo.toml` before packaging.
5. Run `npm run tauri:exe` to build the standalone release executable without an installer, or `npm run dist` to create the Windows NSIS installer.

The Rust backend uses SQLite at `%APPDATA%/studyflow/studyflow.sqlite`, the same location as the existing Electron app. Use Settings → Back up database to choose a backup location. To run the legacy Electron shell during migration, use `npm run dev:electron`; its installer command remains `npm run dist:electron`.

## Social features and shared accounts

1. Create a Supabase project on its free plan. Free projects currently include 500 MB database space and may pause after a week of inactivity, so the leaderboard can be unavailable until a paused project resumes. See [Supabase pricing](https://supabase.com/pricing).
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](supabase/schema.sql), then run [`supabase/social_schema.sql`](supabase/social_schema.sql). The second file adds usernames, privacy-aware profiles and stats, friends, groups, invitations, realtime chat, challenges, notifications, achievements, and deduplicated session sync. It also installs row-level security policies and server-side leaderboard/stat functions.
3. In Project Settings → API, copy the Project URL and the **anon/public** key. Never put a `service_role` key in this app.
4. Copy `.env.example` to `.env.local`, then fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
5. In Authentication → Providers → Email, turn off **Confirm email** if users should enter immediately without a verification link. This is a Supabase dashboard setting; the desktop app cannot change project authentication policy. In Authentication → URL Configuration, add `studyflow://auth/reset` to the allowed redirect URLs so password recovery returns to the desktop app.
6. Restart `npm run dev`. Each person must use the same Supabase project URL/key in their `.env.local`, then create an account under Discover Students, Friends, Groups, or Leaderboard. Pick a unique username. Emails and private session notes are never displayed or synced.
7. Use the social tabs to discover students, send/accept requests, create or join groups, chat in group workspaces, and compare daily, weekly, monthly, all-time, or friends-only totals. Profile → Study statistics visibility controls whether stats appear publicly or to friends. You can upload a PNG/JPG/WebP avatar or group picture (5 MB maximum), or paste an image URL.

Study sessions and notes remain in SQLite. When signed in, completed session IDs are queued locally and uploaded with an idempotent server function when online. The cloud accepts bounded completed records and prevents duplicate uploads; because the desktop client can be modified, client-only offline records cannot be cryptographically proven to reflect real study time. Cloud records are limited to eight hours per session and cannot be future-dated. Group chat uses Supabase Realtime and PostgreSQL persistence.

The personal timer, subjects, tasks, notes, flashcard decks, planner, analytics and SQLite history work without Supabase. Timer state is saved locally and restored after restart. Social pages and account creation need the shared project and an internet connection.

The Tauri release reads the Supabase URL and public anon/publishable key at build time. Packaged users do not need to configure either value. Never expose a Supabase secret/service-role key in the desktop app.

## Automatic Windows updates

The current Tauri build does not yet install updates in-app. Until updater signing is configured, users must install each new NSIS release manually. Tauri requires a signing key for updates; keep the private key outside the repository and store it as a protected GitHub Actions secret before enabling updater artifacts. For a release, update `version` in `package.json`, `package-lock.json`, and `src-tauri/tauri.conf.json`, create a matching `v<version>` tag, and push the tag. The GitHub Actions workflow builds and publishes the NSIS installer. Set the repository Actions variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` before publishing; the latter is the client-safe public key. Never add `.env.local` to Git.

## Notes

Study sessions are persisted when finished from Focus Room. Flashcards use a simple local review schedule. Planner blocks currently use a one-hour default when created; recurring schedules and richer calendar editing remain future work.
