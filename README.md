# Kinway for Home Assistant

One private household can share phone locations, review driving reports, post check-ins and manage offline maps through Home Assistant. The app works with the Android and iOS Companion apps. Administrators choose who can open Kinway, and each participant controls their own sharing.

Locations and trip history live in the app’s private storage. Regional map downloads disclose the server IP and selected region to Geofabrik. Optional phone alerts may pass through Apple or Google. Review the permissions and data handling before installation.

**Safety** — GPS samples can be sparse. Speed, street names and drive events are estimates. Kinway cannot detect crashes, contact emergency services or guarantee alert delivery.

## Install from the Home Assistant app store

[Add Kinway to Home Assistant](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Flovshrm24%2Fkinway)

1. In Home Assistant OS, open **Settings → Apps → Install app → ⋮ → Repositories**.
2. Paste `https://github.com/lovshrm24/kinway`, choose **Add**, then close the dialog.
3. Find **Kinway** under **Kinway for Home Assistant** and select **Install**. Home Assistant builds the app on your device. Allow several minutes for the first build and keep internet access available.
4. Enable **Start on boot**, start Kinway and choose **Open Web UI**. Keep **Show in sidebar** off if only selected non-admins should see the dashboard button.
5. Open **Kinway → Settings**, choose users, link phones and save. Each participant starts sharing from their own account. For maps, select a region in **Offline street maps** and choose **Download map**.

Use Home Assistant OS with Core 2026.12.0 or newer and an up-to-date Supervisor on 64-bit ARM or x86. This custom repository is installed directly through the app store. No HACS, Samba, GitHub login or manual map transfer is needed.

## Updates and existing local installs

Home Assistant offers an update when a newer version appears on this repository’s default branch. Check **Settings → Apps → Install app → ⋮ → Check for updates** to refresh manually. You can enable automatic updates on Kinway’s app page. Use the same repository URL each time. Updates within this installation retain the app’s private data.

**Moving from a local installation** — Home Assistant assigns a different app ID to the GitHub installation. It starts with separate settings, maps and history. Back up the local app and export any trips you need before switching. Stop the old app and disable its start-on-boot setting to prevent duplicate tracking. Keep it installed until you have verified the new one. Reconfigure access and phones, opt in again, download the maps you want and replace your old dashboard card. There is no automatic history import.

[Setup and privacy guide](kinway/DOCS.md) · [Release notes](kinway/CHANGELOG.md)

## Maintaining the repository

Run `node --test kinway/test/*.test.mjs` with Node.js 24 from the repository root. To publish an update, commit tested app changes, release notes and a higher `version` in `kinway/config.yaml` together on the default branch. Keep the repository URL and `slug` stable. Supervisor builds from `kinway/Dockerfile`. A GitHub release tag alone does not trigger a Home Assistant update.

Keep any phone data, credentials, exports, database files and backups outside this repository. Use synthetic data when reporting issues.
