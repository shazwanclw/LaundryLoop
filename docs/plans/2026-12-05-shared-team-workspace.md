# Shared team workspace

The LaundryLoop prototype opens one team workspace from Supabase. The creator shares a private join code with teammates. Supabase guest identities control access while Customer, Operator and Administrator remain demo views of the same records.

1. Create a team table, membership table and narrow create/join functions. Apply the additive migration to the connected LaundryLoop project after verifying the access rules in PostgreSQL.
2. Load the workspace from Supabase at startup. Offer a one-time import of the creator’s earlier browser workspace or private cloud backup. Keep team edits in memory until Supabase confirms the save.
3. Serialize versioned writes. Refresh the latest team state periodically. If a revision changes before a save, keep the unsaved copy available for export and let the user load the newer team version. A single browser drives the automatic demo clock at a time.
4. Give every view a save status and a way to copy the code. Verify the complete flow with two independent browser sessions, including a live edit, reload and access without membership.
