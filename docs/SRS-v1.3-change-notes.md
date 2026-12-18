# Saheli Safar SRS v1.3: Proposed Changes and Open Decisions

Prepared for: supervisor review (Ms. Faryal Zia)
Base document: SRS v1.2 (approved 26 October 2026)

## Part A: Changes that align the SRS with the implemented system

| # | Section / Req. | v1.2 says | Proposed v1.3 wording | Reason |
|---|---|---|---|---|
| A1 | 1.2, 3.4, 4.1 Step 4, REQ-006, REQ-007, REQ-008, Alt. Flow C | Verification email contains a verification **link** | The system shall email a **6-digit verification code** valid for 5 minutes. Codes are single-use, limited to 5 wrong attempts and may be resent after 60 seconds. Invalid, expired or used codes are rejected without changing account state. | A code is completed inside the mobile app without leaving it, and works when the email is opened on another device. |
| A2 | 4.1 Step 1–3, REQ-001 | Registration form includes the password; the account is stored unverified | Registration collects full name, email and mobile number. After the email code is verified, the passenger sets a password, and only then is the account activated. Verification creates a pending account; leaving before setting a password leaves it pending and resumable by registering again with the same details. | No unverified account ever holds a password. |
| A3 | 4.2 Step 1, REQ-010 | Login with email and password | Passengers and drivers log in with **email or mobile number** and password; administrators with email and password. | Matches the implemented login. |
| A4 | 4.2 Alt. Flow B, REQ-013 | Unverified email is denied | Add: a passenger whose registration is incomplete is told to finish registration and is offered a link to do so. | Implemented in Phase 0. |
| A5 | 4.1 Alt. Flow B | Offer login when the email is in use | No change in wording; now implemented ("Log in instead" link). | Traceability. |
| A6 | 2.3, 4.23, REQ-154 | Verification by a "verification-capable role" | Full Access administrators may verify passengers, drivers and vehicles; Standard Access administrators may not. | Defines which of the two roles verifies. |
| A7 | 4.22, 4.23, 4.15 | Vehicle records | Vehicles are separate records with their own verification status. Seating capacity is fixed by vehicle type: Suzuki 6, Hiace 10, Coaster 22. A trip's seat count equals its assigned vehicle's capacity. | Matches the vehicle module. |
| A8 | 4.24 | Fares and schedules | Each schedule carries a default fare in whole rupees, copied to each trip when it is created and editable per trip. Each trip records its exact departure time and route when created, so later schedule edits do not change existing trips. A schedule and date can have only one non-cancelled trip. Cancelling a trip records the time, administrator and a reason. | Matches the data model. |

## Part B: Proposed change that needs approval

| # | Section | Proposal |
|---|---|---|
| B1 | 4.2 Exception flow, NFR-11 | Keep 15-minute access tokens, and add a **refresh token** (for example 30 days, stored in device secure storage, revoked on logout and password reset) so passengers are not logged out during a trip, live tracking (4.10) or while showing a QR ticket (4.8). Without it, every session ends after 15 minutes. |

## Part C: Open decisions (TBD items)

| TBD | Question | Team recommendation |
|---|---|---|
| TBD-01 | How does an SOS reach the emergency contact, given that SMS is out of scope? | **Email** to the emergency contact (address collected in 4.3) using the existing Gmail SMTP, containing passenger name, time, trip and a map link to the last known location. The admin dashboard alert (REQ-080) stays the primary channel. Optional: the passenger's phone opens a pre-filled WhatsApp/SMS message she sends herself. |
| TBD-02 | Route-deviation distance and duration | **150 m** from the route line, sustained for **60 seconds** (6 consecutive GPS updates at 10 s), with a single alert per continuous deviation (REQ-231). Values kept configurable. |
| TBD-03 | Public website pages | Already built: Home, About, Passengers, Drivers, Contact (with contact form) and a page-not-found page (REQ-239). Record these as the resolved page list. |

Once decided, the TBD rows move into the requirement text and Appendix C is updated.
