# Release 4.2 – Go / No-go criteria

Owner: Release Manager · Approved by: Engineering Head

A release is a GO only if every criterion below is met.

1. All Stories in the fix version are Done.
2. No open Bugs with priority Highest or High.
3. The last 3 runs of payments-ci on main succeeded with zero failed tests.
4. Test pass rate on the latest main run is at least 99.5%.
5. Security scan on the latest main run is "passed". A "warning" needs written sign-off from the Security Lead.
6. All compliance tasks (PCI-DSS) in the fix version are Done.

If any criterion fails, the release is NO-GO unless the Engineering Head records an exception.
