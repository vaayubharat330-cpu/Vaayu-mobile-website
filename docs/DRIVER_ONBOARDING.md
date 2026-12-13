# Vaayu driver onboarding (built 13 Dec 2026)

One flow, three doors: the driver app, the web page `/register` (the WhatsApp link opens this), and the legal team page `/legal`.

## What the driver does
1. Signs in with the phone number (one-time code). The phone is not asked again.
2. Consent (spoken and on screen). Saved with version, language and channel (APP or WEB).
3. About you: full name and current address.
4. Photos, one at a time, each spoken in English, Hindi or Telugu (mute button): selfie, Aadhaar, PAN, bank passbook (or typed bank details), driving licence, RC, PUC, insurance, vehicle photo.
5. "My application" screen: stage, messages from Vaayu, date of birth and one emergency contact.

Required for approval today: selfie, PAN, driving licence, vehicle photo. Optional for now: Aadhaar, bank, RC, PUC, insurance (decision pending whether bank, RC, PUC become mandatory).

## What the server checks (every photo)
Blur and quality, wrong document, expired document, name mismatch against sign-up and other documents, duplicate identity, face match (selfie vs ID photo, open-source model), IFSC format and account digits for bank, vehicle number and validity for PUC. A bad photo gets a plain reason and the same step again; nothing is stored. After 3 failures the driver is pointed to WhatsApp help (needs `VAAYU_SUPPORT_WHATSAPP` set).

## What is stored (minimum)
Documents in `private_uploads`. Aadhaar: last 4 digits only. Bank: holder name, IFSC, last 4 digits (typed bank details are marked unverified). Full ID or account numbers are never stored. Consent record, case history, messages and the legal access log live in the database.

## Case stages
APPLIED, DOCUMENTS_IN, NEEDS_ATTENTION, POLICE_PENDING, POLICE_SUBMITTED, CLEARED or ADVERSE, ACTIVE, SUSPENDED, REMOVED. ACTIVE only after CLEARED. Reminders go out at 1, 3 and 7 days of silence (hourly job). Messages are written in English, Hindi and Telugu and wait in an outbox until a WhatsApp or SMS provider is connected.

## Legal team page `/legal`
Sign in with an admin account whose role is `LEGAL` (add to `VAAYU_ADMIN_USERS_JSON`). Case list by stage, driver details, documents with their checks, view each photo, download a verification package (JSON), mark sent to police with a reference, record the answer, give or suspend access, access log. Every view and export is logged. Police verification is done by people through the proper process; the page only records it.

## Still open
Message sending (provider accounts), WhatsApp support number, mandatory-document list, whether a driver with a pending police check may take limited trips, payout bank details (a payment provider must hold full account numbers), liveness check, tuning the face thresholds on real photos.

## Run it
Legal and registration pages are plain files in `apps/backend/public`. Tests: unit (`legalPortal`, `driverRegister` browser specs, `driverOnboarding`, `kycBankAndPuc` unit), app tests `driver_guided_documents_test` and `driver_my_application_test`.

## Preprocessing, accepting and storing (14 Dec)

**Preprocessing** (`services/imagePreprocess.js`, before any reading of the photo)
- Turns the photo upright from its EXIF orientation, then measures size, sharpness, brightness, contrast, glare and how much of the frame the document fills.
- A photo that fails is sent back at once with a plain reason (blurry, too dark, glare, too small, low contrast, document too small in frame). Nothing is stored for it.
- Text is read from an enhanced copy (upright, greyscale, contrast stretched); faces are matched on the original.

**Accepting** (one decision per photo, in this order)
1. Photo quality gate (above) -> retake.
2. Right document type? A licence sent as PAN -> retake with "not the document you selected".
3. Required fields readable and valid (number format, expiry, age, name against the name given) -> retake or reject.
4. Duplicate identity: the same PAN, Aadhaar last 4, licence or vehicle already on another account -> rejected, nothing stored.
5. Selfie against the face on the licence -> human review if they do not match.
6. Otherwise AI_APPROVED, or HUMAN_REVIEW when something is unclear. Only documents that pass are kept.
Required for approval stay: licence, PAN, selfie, vehicle photo. Aadhaar, bank, RC, PUC and insurance are asked but optional until you decide.

**Storing**
- Personal details keep only: name, current address, date of birth, emergency contact, bank holder name, IFSC and the last 4 digits of the account. The full account number and the full Aadhaar number are never stored.
- Document photos are kept in `private_uploads/driver_documents` (mode 600, not on GitHub, not web-served). With `VAAYU_DOC_KEY` set in `.env`, every new photo is encrypted (AES-256-GCM); older plain photos still open. Lose the key and sealed photos are unreadable, so back it up privately.
- Photos are served only to the driver who owns them, admins with document access, and the legal portal; every legal view is written to the access log.
- A details save is all or nothing: if one field is wrong, none of the others are applied.
- Still to decide (needs you): how long photos are kept after a driver is cleared or removed, and who may delete them.

## Who decides what (14 Dec)

1. **Driver** registers (app or `/register`). From the moment they agree, the driver is *locked*: the duty switch and `/api/driver/status` answer 403 `ACCESS_PENDING`, and dispatch skips them.
2. **Legal** (`/legal`) reviews, records "sent to police" with a reference, then records the answer: **Cleared** or **Adverse**. Legal cannot give access. An adverse answer also marks the driver as not approved at once.
3. **Admin panel, tab "Driver Access (after legal)"** lists every onboarding case. For a *Cleared* case the admin can **Give access** (driver profile becomes APPROVED and unlocked) or **Do not accept**. For an active driver: **Suspend** / **Restore access**. The server refuses access for any case that is not cleared.
4. The driver is told at each step (in-app messages, English/Hindi/Telugu).

API: `GET /api/admin/onboarding/cases`, `POST /api/admin/onboarding/cases/:driverId/access {status: ACTIVE|SUSPENDED|REMOVED}` (ADMIN and SUPER_ADMIN only).

Tests: `test/browser/driverEndToEnd.spec.js` runs the whole journey with brand-new accounts in real browsers (opt-in: needs fresh sample documents from `test/tools/gen_kyc_samples.py`, see its header).
