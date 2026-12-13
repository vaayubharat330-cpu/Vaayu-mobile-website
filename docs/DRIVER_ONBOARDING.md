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
