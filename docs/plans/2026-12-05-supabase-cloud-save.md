# Supabase cloud save implementation plan

Keep the LaundryLoop prototype available immediately from browser storage. Add a guest cloud backup under Demo Controls with explicit opt-in.

1. Exercise the sync controller with tests for guest opt-in, debounced changes, conflicting copies and a failed connection. Use the existing workspace import validation for restores.
2. Add a Supabase adapter and a migration for an owner-scoped `demo_workspaces` row. Use the latest known database timestamp to detect concurrent changes before writing. Read the cloud copy before resuming any saves.
3. Show connection, save and conflict states in Demo Controls. Let the user choose which copy to keep. Pause cloud saving on demo reset so the cloud copy remains available.
4. Document the environment variables and Free project setup. Verify the existing local journeys and the cloud sync cases. Run a hosted round trip when project access is available.
