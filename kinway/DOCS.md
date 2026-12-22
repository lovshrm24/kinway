# Kinway · Home Assistant OS setup

Kinway is a local family locator and trip journal for one trusted household. It works with the Home Assistant Companion app on Android and iPhone. No Life360 account, subscription, map key or additional phone app is required. This is an independent app. Test it on your own equipment before depending on it.

**Safety boundary** — A help request posts a message to the family. Delivery can fail. Kinway cannot detect crashes, summon emergency services, provide roadside assistance, identify the person driving or reliably detect phone use. Never interact with a phone while driving.

## 1. Install from the Home Assistant app store

[Add Kinway to Home Assistant](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Flovshrm24%2Fkinway)

1. In Home Assistant OS, open **Settings → Apps → Install app → ⋮ → Repositories**.
2. Paste `https://github.com/lovshrm24/kinway`, choose **Add**, then close the dialog.
3. Find **Kinway** under **Kinway for Home Assistant** and select **Install**. Home Assistant builds the app on your device. Allow several minutes for the first build and keep internet access available.
4. Enable **Start on boot**, start Kinway and choose **Open Web UI**. Keep **Show in sidebar** off if only selected non-admins should see the dashboard button.
5. Open **Kinway → Settings**, choose users, link phones and save. Each participant starts sharing from their own account. For maps, select a region in **Offline street maps** and choose **Download map**.

Use Home Assistant OS with Core 2026.12.0 or newer and an up-to-date Supervisor on 64-bit ARM or x86. This custom repository is installed directly through the app store. No HACS, Samba, GitHub login or manual map transfer is needed.

## Updates and existing local installs

Home Assistant offers an update when a newer version appears on this repository’s default branch. Check **Settings → Apps → Install app → ⋮ → Check for updates** to refresh manually. You can enable automatic updates on Kinway’s app page. Use the same repository URL each time. Updates within this installation retain the app’s private data.

## Move from Samba to the GitHub installation

Home Assistant assigns different app IDs and private storage to the local and repository installations. Use this procedure on the **same Home Assistant server** with the same user IDs. Kinway 0.4.0 adds **Settings → Backup & restore** for administrators. Older versions require one last local code update to get the export button.

1. **Protect the original first.** Make a [Home Assistant backup](https://www.home-assistant.io/common-tasks/os/) that includes the local Kinway app. Save the backup and its recovery key somewhere safe. Keep the local app installed. Wait until drives are complete and finish check-in timers. Save any pending settings.
2. **Update the local copy in place.** Extract the local Kinway ZIP (0.4.0 or newer), or download [the repository source](https://github.com/lovshrm24/kinway/archive/refs/heads/main.zip) and locate its inner `kinway` folder. Copy the contents of that folder into the existing `\\homeassistant.local\local_apps\kinway` share, allowing file replacement. Check that `config.yaml` is directly inside `kinway`. Avoid a nested folder. Leave the app's private storage and map folders alone. Go to **Settings → Apps → Install app → ⋮ → Check for updates**. Select **Update** on the existing **local** Kinway, then start it. [Home Assistant’s local update instructions](https://contributors.home-assistant.io/apps/first-app/#5-install-the-update) explain how this rebuilds the app.
3. **Export from the local app.** Use a desktop browser on a trusted connection, preferably HTTPS. Open the local Kinway web UI as an administrator. Go to **Settings → Backup & restore → Create backup**. Enter and confirm a strong, unique password of at least 12 characters. Select **Download encrypted backup**. Check that the `.kinway` file was saved. Record the trip, GPS and activity counts. Save the password separately. There is no password recovery.
4. **Stop the local app** and disable its **Start on boot** and watchdog. The file captures a point in time. Records created after export will stay in the old app. Avoid using either app for new activity during the move. Keep the old installation until the new one is verified.
5. **Install or update the repository copy** to 0.4.0 or newer from [Kinway for Home Assistant](https://github.com/lovshrm24/kinway). Start it and choose **Open Web UI** from that app's page. If the destination is already in use, pause its sharing and finish any timers before continuing.
6. **Verify before replacing.** In **Settings → Backup & restore → Restore backup**, select the file and enter its password. Choose **Preview backup**. Compare the date, counts, retention, members with access and downloaded regions. Save the map list for later. Cancel if anything looks wrong. A preview alone leaves the current records intact.
7. **Restore.** An occupied destination requires you to download a separate recovery copy first. This copy uses the password you entered for the incoming backup. Verify that it was saved. Type `RESTORE` and choose **Replace and restore**. Kinway replaces the destination records in a single transaction. It does not merge histories. If data changes during review, preview the file again.
8. **Check the result.** Compare **Drives** and **History** for several dates and members. Set the report period to include older trips. Check roles, routes, permissions, linked devices, notifications and places. Download any missing regions in **Offline street maps**. Replace the old dashboard button using **Settings → Dashboard visibility** in the new app. Each member should choose **Start sharing** from their own account when ready. Recreate any check-in timers. Enable start on boot for the new app.

If the move fails, leave the local data intact. Stop the repository app before restarting the local app. A recovery file can also be restored through the same screen. Never post a backup, password or private screenshot in a GitHub issue.

### What the Kinway file contains

- Kinway settings, including access choices, phone and alert assignments, notification preferences, units, thresholds, retention period and selected zone IDs. The exporting administrator must still be an administrator on the destination. Existing Home Assistant accounts, device entities and zones stay in Home Assistant.
- All retained GPS points, completed trips, event details, role labels, family messages, alerts and check-ins. Valid drives in progress are closed on import. Unfinished drives that have not qualified as trips keep their recorded points. Live sharing, event opt-ins, scheduled resumes and active timers are reset for privacy. Check access carefully because restoring an older file can bring back removed permissions and previously deleted records.
- A list of downloaded catalog regions in the preview. Offline tiles and manually supplied maps are separate. Existing destination maps stay in place. The restore process never requests maps over the internet. The Home Assistant dashboard, app startup options, credentials and server tokens are outside this file.
- Normal retention rules continue after restore. Expired data can be pruned automatically. The file cannot recover data deleted before export. Keep the original encrypted file if you need a historical archive.

The transfer uses the Home Assistant ingress connection between your browser and Kinway. A backup is encrypted with AES-256-GCM and a key derived using scrypt with a fresh salt. Use a secure connection because the password is processed by the app. Temporary working files, including an unencrypted database snapshot or validated records, use private app storage. They are cleaned up on completion, cancellation, after 15 minutes of inactivity or on next startup. Allow free space for temporary database copies. The transfer supports encrypted files up to 512 MiB and expanded records up to 4 GiB. Ordinary Kinway database storage is unchanged. Keep Home Assistant backups protected independently.

If Kinway does not appear, refresh the store and verify the minimum Core version and CPU architecture. For build or access errors, check **Settings → System → Logs → Supervisor**. Wait until Home Assistant has verified the user directory, then reload the app. Keep port 8099 internal.

## 2. Prepare each phone

Get each person's agreement before linking their phone. Install the official **Home Assistant Companion** app. Each person should connect to your instance with their own account and enable location reporting with coordinates. Zone-only reporting does not provide a route.

- **Android** — Grant precise location and background access. In Companion app settings, open **Manage sensors → Background Location**. Enable Background Location and Location Zone. For more detail, try high accuracy at a 5-second interval and restrict it to the car's Bluetooth connection. Frequent GPS updates consume battery. The battery level sensor is useful. The optional **Interactive** binary sensor records screen wakes, which may come from notifications or a passenger.
- **iPhone** — Grant **Always** location access and enable **Precise Location**. Enable Background App Refresh. iOS decides when to send significant location changes. A trip may yield very few points, even with all permissions granted.
- **Away from home** — Your phone must be able to reach your Home Assistant instance over cellular data. A private VPN to your home network is one option. Keep it connected when testing. Do not forward the app's internal port. Switch off Wi-Fi briefly while stationary and check whether Home Assistant receives the next update.
- **Check the source** — In Home Assistant Developer Tools → States, check the phone's `device_tracker` for latitude, longitude, positive GPS accuracy, and speed if available. Pick the Companion GPS tracker, not a router's home/away tracker. If you add sensors, zones or phones after starting Kinway, restart Kinway to refresh its lists.

## 3. Select users and link devices

1. In **Kinway → Settings → Access & phones**, expand each user. Administrators and the owner always have access. Other accounts are blocked until you enable **Allow access to Kinway**. Check the ID suffix if two people have the same display name.
2. Select one unique GPS device tracker per participating account. Optional fields take a numeric battery percentage sensor, an Android interactive binary sensor and the matching `mobile_app_…` notification service for that person. Verify the device assignments with each person. Leave unused fields empty.
3. Select the Home Assistant zones to use for place alerts. Create or adjust zones in Home Assistant first. The selected names, centers and radii will be visible to everyone with app access. Avoid overlapping zones.
4. Choose units, a high-speed threshold in **km/h** even when displaying miles, retention from 1 to 365 days, and a stale-location interval. Defaults are 110 km/h, 30 days and 60 minutes. Save family settings.
5. Keep **Show in sidebar** turned off. In Kinway Settings, use **Copy card** under **Dashboard visibility**. In the desired Home Assistant dashboard, edit it and add a **Manual** card. Paste the generated YAML and save. If clipboard permission fails, select the YAML directly. Kinway reads the installed app ID from Supervisor to generate the correct dashboard path. Replace the card after changing membership.
6. Each member opens Kinway from their account, checks the linked tracker, and uses **Settings → Start sharing**. Collection begins with the next accepted update. Check **Map** for the timestamp. Users can pause indefinitely or for an hour. Changing the assigned location, battery or screen sensor resets consent. Members who only view the household do not need a linked phone.

The standard sidebar switch cannot target individual users. The dashboard button controls discoverability. The server separately checks every page, API and map request against authenticated Home Assistant IDs. A blocked user who knows the URL is denied. Revoking access stops future access to Kinway after saving. Previously viewed data and exports cannot be recalled. Home Assistant's own maps, history, tracker states and permissions are separate. Review them independently, especially if you have guest accounts.

## 4. Test the family features

- **Map** shows last reported positions, accuracy, time and available battery readings. The page polls every 15 seconds. This does not force a phone update. A stale pin may be hours old. Choose a person to see coordinates or their history. Drag to pan and use the zoom and fit buttons. Closely spaced pins can be offset for readability.
- **History** shows one local calendar day of recorded positions, place transitions and CSV export. Dashed lines show intervals over 30 seconds. Gaps longer than five minutes break the path. Lines connect samples and do not follow roads.
- **Family** displays the latest 120 posts and events. Try a message and an **I'm safe** check-in from a second account. A timed check-in can be cancelled or cleared by checking in. An overdue timer posts an alert once the app and Core are running. A manual help request requires confirmation. Agree on a separate emergency contact plan.
- **Phone alerts** start off. Once a target is linked, its owner can opt in under Settings. Each recipient chooses activities and people under **My notifications**. Test with an ordinary message from another account. No delivery receipt is available. Updated places, low battery at 15% or less, stale locations, newly detected high-speed events and completed trips also appear in the feed. A battery alert resets above 20%.
- **Find my phone** — With sharing and phone alerts enabled, use **Request my phone location** under Settings. This sends a Companion location request only to your own configured target, limited to once per minute. The operating system may delay or ignore it. This cannot locate a powered-off phone.
- **Extra foreground GPS** is optional. From the linked phone, while parked or as a passenger, enable it in Settings. This samples the device currently displaying Kinway. HTTPS, browser permissions and an awake foreground page are required. Stop it in Settings when finished. Background tracking normally comes from Companion.

### Choose notifications by member

Personal phone alerts work through the Home Assistant Companion app. They do not require a blueprint, automation, alias or the Home Assistant events switch.

1. **Administrator** — In **Kinway → Settings → Access & phones**, find the person who will *receive* the alerts. Set **Notify this person’s phone** to their own Companion notification target. Verify the assignment with them. In **Places & reports**, select **Home**, **School** or other zones. Save family settings. Restart Kinway after adding phones or zones to Home Assistant.
2. **Recipient** — Sign in with your own account and open **Kinway → Settings → My notifications**. Verify the phone listed under the switch. Select **Send test**. This sends a test notification to the linked phone even if alerts are off. Tap it to check that Kinway opens your notification settings.
3. Turn on **Enable phone alerts**. Select how much information to display. Open a member’s name. Use **Clear all** if you want to start with that member muted.
4. For example, select **School → Arrives**, **Home → Leaves** and **Drive finished** for Alex. Choose different alerts for other people, including yourself. Review **Help requests** and **Overdue check-ins**. Unchecked alerts stay muted.
5. Select **Save notifications**. To pause delivery later, turn off the switch and save. The selections stay saved. If an existing automation sends the same alerts, turn it off after checking the new setup to avoid duplicates.

| Display option | What the phone receives |
| --- | --- |
| Activity · hide names | Describes the event, such as “Someone arrived home” or “Someone finished a drive”. Other zones appear as a saved place. |
| Names, places & trip summaries | Member name, zone name for arrivals and departures, and distance, duration, peak speed and available score for completed drives. |

These choices affect your phone only. The feed and separate Home Assistant automations continue independently. Your previous alert selections carry over. After saving, new members and new zones start muted for you. Reassigning your notification target turns alerts off and resets detail to **Activity · hide names**. Encrypted backups include these settings. Verify phone assignments after restoring.

Location, driving, stale-location and battery alerts depend on the tracked person sharing. You can keep your own location paused while receiving alerts. The first fix establishes a baseline. Place alerts need a subsequent crossing. Drive start waits for enough GPS evidence to qualify. The person may be a passenger. Each member has one low battery choice. The 15% alert resets above 20%, and the below-10% alert resets at 10% or above.

Delivery can fail or be delayed. Home Assistant accepting a test does not confirm delivery. [Companion notifications](https://companion.home-assistant.io/docs/notifications/notifications-basic/) may use Apple or Google and appear on a lock screen. Select **Activity · hide names** to limit disclosed information. This still reveals the type of activity and distinguishes the Home zone. See [Local Push](https://companion.home-assistant.io/docs/notifications/notification-local/) for supported connection conditions.

### Open an alert on your phone

Kinway 0.7.0 adds [Companion notification links](https://companion.home-assistant.io/docs/notifications/notifications-basic/) for Android and iPhone. The new wording and links apply to alerts sent directly by Kinway after updating. Existing notifications and messages sent by separate automations are unchanged. Older Private and Activity only settings now use **Activity · hide names**. To show a person’s name, go to **Settings → My notifications → Show in notifications → Names, places & trip summaries** and save. Message contents and GPS coordinates stay out of the push.

| Tap this alert | Where it opens |
| --- | --- |
| Drive finished | **History** with that exact trip, its route, score when available and replay. Select **Day history** to see that day or **All trips** for reports. |
| Arrival or departure | **History** for the member on that date. The event and time are highlighted, with a blue marker when its GPS fix is available. |
| Drive start, speed, hard braking or acceleration | The member on **Map** during the drive. Once saved, the trip opens in **History** and matching driving events are selected. |
| Low battery or stale location | **Map** focused on that member and their latest available information. |
| Help, check-in, overdue timer or message | **Family** with the specific activity displayed at the top. |
| Test notification | **Settings → My notifications**. |

Open the notification using the same Home Assistant account that received it. The link contains the app path and a random reference. Kinway resolves the reference locally after checking the recipient and current member access. Links survive a restart and expire with retention. Erasing records invalidates related links. Restoring a backup clears notification links on that installation. Old links cannot open a different record. If the app address is temporarily unavailable, a notification can arrive without a link. Reopen Kinway, verify the connection to Home Assistant and use **Send test** again.

## 5. Read a driving report

After a normal trip, wait for a stop or about five minutes without another fix. Open **Drives** and select the person and period. Choose a trip for its route, elapsed time, speed chart, event times and data coverage. Mark your own trip as **Driver**, **Passenger** or **Unsure**. Passenger trips remain in history and CSV but are excluded from totals. Unclassified trips count in totals. Reports use the viewer's calendar and group by trip start. The CSV uses UTC timestamps.

| Measurement | How to interpret it |
| --- | --- |
| Trip detection | At least two credible movement segments near or above 6.7 m/s, at least 200 m of travel and at least 10 seconds elapsed. A 150-second observed stop or a gap over five minutes ends a candidate. Bikes, trains and passenger journeys can qualify. |
| Distance and speed | Straight-line distances between accepted moving points. Mean speed divides that distance by elapsed time. Peak uses available phone speeds or segment estimates where missing. The speed graph uses reported speeds only. |
| High speed | Each crossing of your chosen threshold starts an episode. Available mapped limits are shown separately in the trip detail. |
| Braking and acceleration | Estimated when two reported speeds are 1–6 seconds apart, both accuracy radii are at most 20 m, and the average change reaches the member’s threshold (default ±2.7 m/s²). These estimates use phone measurements. Even five-second sampling can miss short events. |
| Screen wakes | A linked screen sensor switching from off to on near a moving sample. This cannot show who used the phone or whether anyone touched it. |
| Missing evidence | Sparse GPS flags an interval over 30 seconds or accuracy worse than 40 m. Fixes older than five minutes, duplicates, poor accuracy over 100 m and implausible jumps are filtered. No data and zero recorded events both require caution. |

Check a familiar route against the timestamps on both phones. Try both the selected and a blocked non-admin account. Verify that pausing removes the current pin, that new points stop, and that an ordinary family message reaches your opted-in devices. Only use the app as a supplementary source of information.

### Scores and comparisons

Under **Drives**, choose a member or everyone. The driving score uses the selected report period. **Compare periods** shows the last seven calendar days, six Monday-based weeks or six months, subject to retention. It includes distance, time, trip count, event count and score. The current period and any period cut short by retention are labeled partial. Trips are assigned by their start time in your browser's local time. Missing data can also reflect when you started recording.

Scores start at 100 per trip. Kinway subtracts 8 for each high speed episode, 6 for each hard brake and 4 for each rapid acceleration, down to zero. The result is a descriptive estimate. Longer trips allow more opportunities to record an event. A high score cannot establish safe driving. Screen wakes and estimated map limits do not affect the score. Individual and household averages weight each scored trip by distance. Passenger trips are excluded. Mark trips as a passenger when applicable.

A usable speed pair requires measured speeds 1–6 seconds apart and both reported accuracy radii within 20 m. **High** GPS reliability requires at least 10 pairs, 80% paired moving segments, no sparse segments and at least 75% time coverage for new trips. **Low** indicates no segments, over 15% sparse segments or under 40% pair or time coverage. Other trips show **Fair**. This describes sampling, not certainty about who drove.

Kinway withholds scores below 500 m, 60 seconds or 10 usable pairs, with more than 5% sparse segments, or with less than 70% pair or measured time coverage. Older trips lack pair durations. They use segment counts and a conservative eligibility check that excludes trips even when six seconds per pair could not cover 70% of the trip. The trip detail identifies these legacy estimates.

In **Settings → Access & phones**, the administrator can override high speed (20–250 km/h), hard braking and rapid acceleration (1–10 m/s² each) for each member. Enter positive magnitudes. Leave fields blank to use the family speed threshold and 2.7 m/s² defaults. Thresholds are saved with each new trip. Editing them leaves existing events intact.

### Replay and road limits

Open a trip while parked. Select **Play**, choose 1× to 120× or drag the slider. Select a numbered timeline event to center the map on the reported fix or an estimated position between fixes. Use **Fit** to return to the route. The marker interpolates between points up to 30 seconds apart and disappears across longer gaps. Green, amber and red segments show reported speed below 80%, from 80% up to the threshold and at or above the trip threshold. Gray means unknown or poor coverage.

**Likely streets** compares measured readings against explicit speed tags on consecutive clear matches. This happens on your device using local tiles. **Update map** once for any Canadian region downloaded before 0.5.0. Older files still render. Other vector maps may omit speed tags entirely. Raster maps have no road attributes. Numeric OpenStreetMap [maxspeed](https://wiki.openstreetmap.org/wiki/Key:maxspeed) values default to km/h. Explicit mph is converted. Unsupported, ambiguous, conditional or directional values may be unavailable. Signs, temporary restrictions, direction of travel and changes since the map download can differ. Follow posted signs.

### Home Assistant automations

Event sharing starts off. It uses the [Supervisor Core API](https://contributors.home-assistant.io/apps/guides/communication/) and [Home Assistant event triggers](https://www.home-assistant.io/docs/automation/trigger/). No extra access token or external webhook is needed.

1. In **Kinway → Settings → Access & phones**, assign a unique alias such as `driver_one` to a linked member. Use lowercase letters, digits and underscores, starting with a letter. Choose any zones you need in **Places & reports**. Save settings.
2. That member opens **Settings → My location → Home Assistant events** on their own account and chooses **Enable events**. Location sharing must also be active. If a different browser is already open, reload it first. Pausing stops future events. A backup restore or change to the alias or linked sensors requires fresh opt-in.
3. Open **Home Assistant → Settings → Automations & scenes → Blueprints → Import blueprint**. Paste `https://github.com/lovshrm24/kinway/blob/main/blueprints/kinway_event.yaml` and review the [blueprint](https://github.com/lovshrm24/kinway/blob/main/blueprints/kinway_event.yaml). Create one automation per desired activity. Choose the alias, activity, optional zone and your own actions.
4. To check delivery, listen for `kinway_event` in **Developer Tools → Events** and choose **Send test event** under **My location → Home Assistant events** while sharing. This sends only your alias and the kind `test`. Check a real change separately. The first position after startup or settings changes establishes a baseline. Events may be missed while Home Assistant is unavailable. They are not replayed on reconnect.

| Example | Activity | Zone | Action to select |
| --- | --- | --- | --- |
| Arrival at school | Arrived at a place | Your selected school zone | Send a notification to your phone |
| Finished journey | Journey ended | Leave blank | Send a notification or update a helper |
| Low battery | Battery below 10 percent | Leave blank | Send a notification |
| Driveway lights | Arrived at a place | Home | Turn on the driveway light |

All events have `member` (alias) and `kind`. **arrived** and **departed** include `zone` (the zone entity ID). **battery_low** includes `percent` when the first fresh reading is under 10% or the value falls below 10%. This is separate from the 15% Kinway feed alert. **speed** includes `speed_kmh`. **braking** and **acceleration** include signed `change_ms2`. **trip_ended** includes `distance_km`, `duration_s`, `peak_kmh`, `gps`, `score` (null when unscored), and counts named `speed`, `braking` and `acceleration`. Trip summaries describe the trip at completion, before later role edits. Pausing or removing a member does not send a trip summary.

For optional dashboard entities, [see the template sensor example](https://github.com/lovshrm24/kinway/blob/main/examples/last_trip.yaml). Update its alias and merge it into your Home Assistant configuration if desired. The blueprint works independently.

**Privacy** — Alias, zone and driving activity can reveal habits. Home Assistant users and integrations outside Kinway may be able to see, retain, forward or imitate these events. Kinway sends no raw coordinates, account IDs, tracker IDs or message text in these events. Erasing Kinway records does not clear Home Assistant history or automation traces. Use the events for convenience only. Avoid automation that would unlock doors or perform other sensitive actions based on these events alone.

## 6. Maps, storage and privacy

### Install, update or remove an offline map

1. Sign in as a Home Assistant administrator. Open **Kinway → Settings → Offline street maps**. Other authorized members can view installed maps. Only administrators can manage files.
2. The default **Canada** collection includes all 10 provinces and 3 territories. Choose the region in the dropdown or type its name. For other countries, switch to **All regions**. The local catalog lists 369 choices including Canada. There is no automatic country detection and no nationwide Canada package. Add neighboring regions separately.
3. **Check size** is optional. **Download map** also checks the size and free space before asking you to confirm. Kinway uses the server’s disk. For Canadian files, it checks for at least six times the download size plus 512 MiB of free space to allow for indexing. Other files require the download size plus 3% and the same reserve. These are estimates. Keep extra space available for Home Assistant, recordings and backups.
4. Follow progress through downloading, building or checking the file, and installation. One job runs at a time. You may close this page while Kinway runs. Large provinces can require several GB and take considerably longer on low-power devices. Avoid restarting the server during a download. If you cancel or lose power, retry from the beginning. The previous copy remains active until the new one passes checks.
5. When **Installed** appears, open **Map**, **History** or a trip in **Drives**. Maps activate without a restart. If another open tab shows the previous map, reload that tab. Use **Update map** to get a fresh copy or **Remove** to delete a downloaded region without deleting trip history. These actions affect the household. There are no scheduled or background map updates unless an administrator starts one.

### Canada and data coverage

The prior catalog only included ready-made Shortbread packages. [Geofabrik’s Canada directory](https://download.geofabrik.de/north-america/canada.html) offers individual OpenStreetMap extracts for every province and territory. Kinway downloads the chosen extract and builds a local spatial index for streets, road names, place names and some rivers, parks and water features. It omits detailed building footprints, ocean fills and complex area relations. Map detail and completeness depend on the source data. A blank edge or a grid can indicate missing coverage. The app does not invent missing street names.

Maps in other regions use Geofabrik Shortbread 1.0 vector packages. Existing supported MBTiles files in the public app configuration folder are still read at startup. Downloaded maps take priority over legacy raster maps. Legacy files stay in their original location and are not removed by the new controls.

### Privacy and storage

Catalog browsing and searching happen locally. **Check size**, **Download map** and **Update map** contact download.geofabrik.de for a broad region. Geofabrik can observe the server's public IP address, the region requested and the time. Kinway does not send GPS points, names, trip history or Home Assistant credentials. The map worker gets only the selected catalog identifier and a storage path. It does not receive the Supervisor token.

Installed maps and temporary files use private storage under `/data/maps`. They can increase the size of app backups. Temporary data is cleared after the job or on the next app start. The phone still needs to reach your Home Assistant server. Road matching and viewing use local tiles through authenticated ingress with no online fallback.

**How to read a trip** — Dots show recorded phone positions. Green lines connect samples. Dashes denote more than 30 seconds between fixes and lines stop across gaps over five minutes. The app estimates street names by comparing fixes to named street lines in the local tiles. It skips fixes with an accuracy radius over 25 m, ignores ambiguous nearby roads and requires repeated matches for the trip list. Long trips can be sampled. It cannot identify every turn, tell which level of a bridge you used, or recover an exact road when GPS is sparse. It does not invent a route across missing data. Closely spaced pins may be offset on the map. Use the numeric coordinates and accuracy for precision.

The installable package contains no region data. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Regional map packages and catalog from [Geofabrik](https://download.geofabrik.de/). The app uses a local renderer for the [Shortbread schema](https://shortbread-tiles.org/schema/1.0/).

### Private storage

Kinway stores its own SQLite database and journal in private app storage under `/data`. It does not use Life360, Arity, online mapping, geocoding, external scripts or analytics. The database is not independently encrypted. Protect your Home Assistant machine and backups. Phone OS location services, Companion, remote access, Home Assistant Recorder, any cloud backups and any installed integrations have their own data handling. Optional Companion push may use Apple or Google. Notifications describe the activity by default, including arrivals at and departures from home. Detailed mode adds names, places and driving statistics. Kinway excludes GPS coordinates and message bodies from notifications. Leave phone alerts disabled if you want only in-app events.

Sharing is for **one household**. Every authorized user can see and export every active member's retained history, including history from before they were added. Pausing hides the current marker but retained history can still reveal the last position. Review membership before sharing. **Delete my records** stops sharing and clears that user's points, trips, timer and posts from Kinway. Administrators can also erase individual records. A shorter retention period prunes older data on save, then hourly. Erasure does not purge Home Assistant, device histories, copies held by other people, backups or previous exports.

## Technical notes

The app uses Home Assistant ingress on internal port 8099 and accepts only the Supervisor ingress peer. No host port is published. It requires the privileged Home Assistant Core API permission to read users, observe state changes and invoke selected Companion notification services. The Supervisor token stays in the backend. The app consumes the Core event stream and holds the entity catalog in memory. Only configured sharing accounts are recorded. Access fails closed if user verification is unavailable. The user directory refreshes about every 45 seconds. Unavailable connections can lose data. There is no automatic backfill, multi-household separation, commercial dispatch, theft insurance or monitored emergency service.

The repository includes readable source and tests. With Node.js 24 in the kinway app subfolder run `node --test test/*.test.mjs`. Tests use synthetic data and a simulated Core connection. They do not verify your phone or your installed Supervisor. Back up securely before updating through Home Assistant.

### References

- [Install a local Home Assistant app](https://developers.home-assistant.io/docs/apps/tutorial/) and [ingress authentication](https://contributors.home-assistant.io/apps/guides/ingress/)
- [Home Assistant Core API access](https://developers.home-assistant.io/docs/apps/communication/) and [conditional dashboard cards](https://www.home-assistant.io/dashboards/conditional/)
- [Companion location behavior on both platforms](https://companion.home-assistant.io/docs/core/location/), [notification commands](https://companion.home-assistant.io/docs/notifications/notification-commands/) and [local push](https://companion.home-assistant.io/docs/notifications/notification-local/)

- [Custom app repositories](https://contributors.home-assistant.io/apps/guides/repository/)
