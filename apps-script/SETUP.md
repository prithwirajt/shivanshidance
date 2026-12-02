# Activate Sia’s built-in RSVP

The code is committed, but replies/email are NOT active until you complete this setup and the deployment URL is connected. Evite has been removed. No existing invitations need importing.

## 1. Create the Google project

1. Sign in to https://script.google.com/ as **siamonaprt@gmail.com**. Use a separate browser profile if multiple Google accounts are signed in.
2. Choose **New project** and name it **Sia RSVP**.
3. Open `apps-script/Install.gs` in this GitHub repository, click **Raw**, and copy the entire file.
4. Replace everything in the new project's `Code.gs` with that content. Save.
5. This is the single-file installer: do NOT also paste Code.gs, Sjcl.gs or Form.html. Those are the maintainable source files and would create duplicate declarations.
6. Under Project Settings enable **Show appsscript.json manifest file in editor**. Replace that manifest with the contents of `apps-script/appsscript.json` from this repository. It requests sending email, external API access, trigger creation and the signed-in email identity; it does not request reading your Gmail inbox.

## 2. Add two private script properties

In Apps Script **Project Settings → Script properties**, add:

| Property | Value |
| --- | --- |
| `GITHUB_TOKEN` | A fine-grained personal access token for `prithwirajt/shivanshidance` only, with **Contents: Read and write**. |
| `ENCRYPTION_KEY` | A fresh 64-character hex key generated using the button at https://shivanshi.ca/rsvp-key-setup.html. |

Create the GitHub token at https://github.com/settings/personal-access-tokens/new. Select only this repository; metadata access is implicit. Choose an expiry that covers the event and planned follow-up, or set yourself a renewal reminder. Repository code, encrypted records and approved blessings are the only files this service writes.

The key-generator page runs entirely in your browser using Web Crypto and cannot send network requests. Save the key in your password manager before leaving that page. Never paste the token or key in chat, GitHub files, issues, or comments. Both belong only in private Script Properties. Do not share editor access to this Google project casually.

Do not change the encryption key, reset/delete `NONCE_COUNTER` or `KEY_ID`, or run a second Google project with the same key. The counter is deliberately reserved before every encryption, including failed writes, to prevent AES-GCM nonce reuse. A lost project/counter needs a carefully planned migration to a new key, not a counter reset. Registration backups contain readable data, not the encryption key.

## 3. Authorize and initialize

1. In the Google editor, select **runSetup** from the function list and click **Run**.
2. Review permissions and authorize with **siamonaprt@gmail.com**. If Google shows an unverified-app notice, verify this is the project you just created before continuing.
3. Successful setup creates `data/registrations.enc.txt` in the same repository, installs the maintenance trigger, and sends a setup-check email to **siamonaprt@gmail.com**.
4. Check that email. Do not delete the script's generated properties or trigger.

## 4. Deploy and connect

1. Select **Deploy → New deployment → Web app**.
2. **Execute as: Me (siamonaprt@gmail.com)**.
3. **Who has access: Anyone**. Guests must not need to sign in to Google. If your account does not offer this choice, stop and report that limitation.
4. Deploy. Copy the deployed URL ending in **/exec** (not /dev).
5. Send that URL back in this chat. It is a public form address, not a secret. We will connect it in `SITE_CONFIG.rsvpAppsScriptUrl`, verify the form, and update the site's pending message.
6. When code changes later, update the existing deployment to a **new version**; saving editor code alone does not update a versioned web app.

Before invitations go out, submit one real organizer test reply. Confirm that (a) encrypted data is committed, (b) the receipt appears only after saving, (c) confirmation arrives from the correct Gmail address, (d) the blessing remains unpublished, (e) CSV backup arrives at Yahoo. The Google email API accepting a message does not prove inbox delivery.

## How registrations and email work

- The on-site form is embedded from your own Apps Script app. It has no Evite dependency, Google Form, spreadsheet or extra attendance database. A direct-form link handles browsers that block Google's embedded form.
- Name, email, phone, Yes/No/blessing-only, adult and child counts (including the responding guest), and an optional 200-character blessing are captured.
- Every reply is encrypted with **AES-256-GCM**, with a 128-bit authentication tag, before writing the text file in the existing repository. No plaintext guest data goes into commits, commit messages or application logs. SJCL 1.0.8 is vendored only for AES-GCM and encoding helpers; unused ECC and OCB2 are not included. The browser-generated key never enters the site or repository.
- First save succeeds, then confirmation is sent. Retrying the same form submission does not make a duplicate record or resend a confirmed email. A newly opened form is a new reply; updates/corrections can be requested by replying to the confirmation email.
- Consumer Gmail Apps Script currently permits about **100 recipients per day**. Five are reserved for organizer mail; confirmations over quota remain pending and are retried by the maintenance trigger. Google may change quotas. Do not promise immediate delivery during a large burst of RSVPs.
- A send with an ambiguous result is marked `sending` or `uncertain`, not blindly resent. After checking email history/delivery with the guest, add its record ID to Script Property `RETRY_EMAIL_IDS`, then run **retrySelectedEmails**. Never requeue an email simply because a guest has not checked spam.
- Basic abuse limits: signed expiring form token, hidden honeypot, 50 replies/hour, 200/day, 3/email/day, and a 900 KB encrypted-file cap. These are not a CAPTCHA or a guarantee against determined automated abuse. Monitor the public app; to pause new replies set `READY` to `no`.
- Guests see an explicit saved receipt, then **Confirmed — return to the home page**. The return button is a user-initiated top-level link, compatible with Google's iframe sandbox.

## Friday backup

The maintenance job checks every five minutes. On Friday from **8 PM America/Toronto**, it sends the full readable CSV to **prithwirajt@yahoo.com** once for that date. Toronto daylight saving time is automatic. Google may delay trigger execution, so 8 PM is a target rather than an exact delivery guarantee.

Run **sendBackupNow** from the editor for an immediate manual backup/test. The CSV includes record IDs, contact information, attendance, counts, blessings, consent, moderation and email status; potentially executable spreadsheet formulas are escaped. It is sent only to the configured Yahoo address. There is no second registration backup repository or database.

If the Friday send fails, Google reports a trigger error to the script owner. Inspect `BACKUP_ATTEMPT` versus `BACKUP_SENT`; unequal values indicate an incomplete or uncertain send. Check Yahoo, then use **sendBackupNow** if needed. Do not clear the attempt marker without checking for duplicate delivery.

## Review and approve blessings

New blessings are private or pending. Nothing is published automatically.

1. Run **sendBackupNow** to receive the current list, or use the Friday CSV.
2. Read each pending blessing. Copy the **id** of only the blessings you approve.
3. In Script Properties add `APPROVE_IDS` containing those IDs separated by commas.
4. Run **reviewBlessings** in the editor while signed in as siamonaprt@gmail.com.
5. Only the approved **name and blessing** are written to `rsvp-blessings.json`. Contact details, attendance, IDs and private notes are never included. The website combines these with any already-approved legacy blessings.
6. To hide a new blessing, put its ID in `HIDE_IDS` and run the same function. Consent must be checked to approve; private notes cannot be approved.

Publicly approved blessings enter public Git history; hiding removes the current display but does not erase older commits or copies. Review before approving. Legacy blessings remain managed through their existing moderation service.

## Technical validation

Run `node tests/rsvp.test.cjs`. It uses isolated mocks and does not contact GitHub, send mail or create guest records. Tests cover independent Node AES-GCM decryption, tamper detection, unique nonces, validation, idempotency, storage failure, email failure, backup deduplication, CSV formula escaping, organizer authorization and public-field allowlisting.

Live Google authorization, anonymous iframe rendering, real Gmail/Yahoo delivery and deployed trigger operation require the organizer setup above; they have not been claimed as tested.

Sources:
- https://developers.google.com/apps-script/guides/web
- https://developers.google.com/apps-script/guides/services/quotas
- https://developers.google.com/apps-script/guides/triggers/installable
- https://developers.google.com/apps-script/guides/html/communication

## If the Run dropdown only shows doGet and submitRsvp

Earlier versions hid organizer commands because their names ended in an underscore. Add this wrapper at the very bottom of Code.gs, outside all existing functions, save, and choose runSetup:

```javascript
function runSetup() {
  owner_();
  return setup_();
}
```

The latest Install.gs already includes visible, organizer-authenticated wrappers for setup, manual backup, blessing review and selected email retries. Do not remove the owner checks or rename private helpers.

## GitHub storage failed (403) during setup

Check the fine-grained token under https://github.com/settings/personal-access-tokens:
- Resource owner: prithwirajt.
- Repository access: Only select repositories → shivanshidance (the public-repositories-only option does not grant write access).
- Repository permissions: Contents → Read and write.
- Token is unexpired and belongs to an account that can write this repository.

Save the token permissions. If creating a replacement token, replace only GITHUB_TOKEN in the Google project's Script Properties. Never send the token in chat.

Replace the Google editor's Code.gs with the latest entire Install.gs, save, then run runSetup again. This version safely retries an initial rejected write while keeping the original key and advancing the reserved nonce counter. Do NOT delete or reset ENCRYPTION_KEY, KEY_ID or NONCE_COUNTER; replacing source code leaves Script Properties intact.



## December 1: remove the guest Google-account dependency

The website now supports a native form at shivanshi.ca/rsvp.html. A stateless server relay sends only RSVP challenge/submission requests to Apps Script. Guest browsers never load Google pages, frames, cookies, or scripts. Registrations remain exclusively in the existing encrypted GitHub file; the relay does not store them. Gmail confirmations, Friday backups, and moderation remain unchanged.

For an existing installation:
1. Open the existing **Sia RSVP** Apps Script project as siamonaprt@gmail.com.
2. Next to Files, click **+ → Script**, and name it **Api**. Replace its starter function with all of [Api.gs](Api.gs). Save.
3. Choose **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy** on the existing web app. Keep **Execute as: Me** and **Who has access: Anyone**. The existing /exec URL stays the same.
4. Do not run setup again, change encryption properties, regenerate keys, or create a new project.
5. Open https://shivanshi.ca/rsvp.html in your normal browser. Submit your own RSVP and verify the confirmation email.

New installations using the updated Install.gs already contain Api.gs. Do not paste Api.gs separately into those projects.

Until the deployed Google version includes doPost, the native page will show an availability message and will not claim a successful save. A timeout keeps the same signed request and frozen payload for safe retry; it never silently creates a second registration. The relay is deployed in the existing Blessings for Sia service, at /api/rsvp/challenge and /api/rsvp/submit. Its source is mirrored under server/rsvp-relay.ts in this repository.


## Organizer alerts and email blessing review
New replies alert prithwirajt@yahoo.com, nmims.monalisa@gmail.com and siamonaprt@gmail.com after the encrypted save, separately from the guest receipt. Alerts apply only to new records. Each alert counts as three recipients against the Google email quota. If quota is low, maintenance retries pending alerts; ambiguous sends are not automatically repeated. Friday backups are unchanged.

For approved-to-share submissions the alert includes the guest’s message and private 14-day links. Choose Approve or Keep off the wall in the email, then confirm on the website. Opening a link does not change a record. Anyone holding that link can decide on that single blessing, so do not forward the email. Private or empty blessings have no links. The first decision wins; the existing owner review remains available for expired links or later corrections.

Upgrade an existing single-file installation: replace Code.gs with the latest complete Install.gs. If Api.gs was added separately in December, clear its contents (the same functions are now in the bundle). Save, then edit the existing web-app deployment to use a new version. Do not rerun setup or change Script Properties. In multi-file source installations update Code.gs and Api.gs together instead. Verify the three organizer inboxes on the next new RSVP, and test a consented blessing before relying on email review.
