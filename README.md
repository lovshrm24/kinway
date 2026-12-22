# Kinway for Home Assistant

One private household can share phone locations, review driving reports, post check-ins and manage offline maps through Home Assistant. The app works with the Android and iOS Companion apps. Administrators choose who can open Kinway, and each participant controls their own sharing.

Locations and trip history live in the app’s private storage. Regional map downloads disclose the server IP and selected region to Geofabrik. Optional phone alerts may pass through Apple or Google. Review the permissions and data handling before installation.

**Safety** — GPS samples can be sparse. Speed, street names and drive events are estimates. Kinway cannot detect crashes, contact emergency services or guarantee alert delivery.

## Tap a notification in 0.7.0

Phone alerts describe the event. Tap a drive completion for that trip’s history and replay, or a place notification for the recorded crossing. Member names and custom zone names are optional. [See all notification destinations](kinway/DOCS.md#open-an-alert-on-your-phone).

## Personal notifications in 0.6.0

In **Settings → My notifications**, choose a different set of arrivals, departures, driving alerts, battery warnings and family updates for each person. Test your linked phone and choose the level of detail shown. [Set up personal notifications](kinway/DOCS.md#choose-notifications-by-member) without a blueprint or automation.

## Driving reports and automations in 0.5.0

Review scored trips, GPS coverage, daily, weekly and monthly comparisons, speed-colored playback and event markers. Set thresholds by member. Update existing Canadian maps to pick up available road speed tags. [Read the driving guide](kinway/DOCS.md#scores-and-comparisons).

[Set up optional events](kinway/DOCS.md#home-assistant-automations) · [Import the automation blueprint](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2Flovshrm24%2Fkinway%2Fblob%2Fmain%2Fblueprints%2Fkinway_event.yaml) · [Example dashboard sensors](examples/last_trip.yaml)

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

**Moving from Samba?** Follow the [migration guide](kinway/DOCS.md#move-from-samba-to-the-github-installation). Update the existing local app in place first. From Kinway 0.4.0, administrators can use **Settings → Backup & restore** to transfer encrypted settings, GPS history, driving reports and activity to the repository installation. Keep the old app installed until verification is complete.

[Setup and privacy guide](kinway/DOCS.md) · [Release notes](kinway/CHANGELOG.md)

## Maintaining the repository

Run `node --test kinway/test/*.test.mjs` with Node.js 24 from the repository root. To publish an update, commit tested app changes, release notes and a higher `version` in `kinway/config.yaml` together on the default branch. Keep the repository URL and `slug` stable. Supervisor builds from `kinway/Dockerfile`. A GitHub release tag alone does not trigger a Home Assistant update.

Keep any phone data, credentials, exports, database files and backups outside this repository. Use synthetic data when reporting issues.
