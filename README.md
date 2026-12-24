# LaundryLoop

LaundryLoop is an interactive CSC3024 Human–Computer Interaction prototype for discovering laundromats and managing laundry services across a fictional 30-shop Bandar Sunway network. Switch between Customer, Operator and Administrator using the **Demo role** control. All three roles use the same saved demo in your browser profile.

## Run locally

Use Node.js 22.12 or later and npm. From the project folder, run:

```bash
npm ci
npm run dev
```

Configure Supabase as described below, then open the local URL printed in the terminal. LaundryLoop opens on the login page. **Continue as guest** goes straight to the customer app. **Register** and customer logins are for show: a typed password is checked for length and then dropped, never stored or sent. Username `admin` with password `admin` opens the business view of Lagoon Loop Laundry only, the same as choosing Business owner in **View as**, and `group` with `group` opens every branch of Loop Laundry Group. This login is part of the prototype’s front end and protects nothing. Each new browser profile starts its own demo.

The example day starts on Monday at 11:00 am Malaysia time, with every timer waiting. In **Administrator → System Controls**, **Start demo** puts the example records back and counts the timers down live, at normal speed, 10× or 30×. **Pause** holds them. **Reset demo** puts reports, checks, laundry, tickets, notifications, recently viewed shops and timers back to the start, so every take looks the same. Keep LaundryLoop open in one tab while the timers run.

## Walk through the five HTAs

| HTA | Walkthrough |
| --- | --- |
| Titus · Machine Availability Monitoring | Use the **12 kg and up** shortcut on Home. Add two shops to Compare. In System Controls, start a simulated cycle on an available washer at Lagoon Loop Laundry, then check the free count. Finish the cycle and confirm readiness as separate events. Disconnect and restore the branch feed in Integrations. |
| Raja · Laundry Completion Notifications | Open Lagoon Loop Laundry → Washer 02. Tap **Add to my laundry**. In System Controls, finish that washer’s cycle or advance eight minutes, then open the completion alert from the bell. To customise, tap **Customise notifications** in Notifications, on Home or in My Laundry. Pick reminder times (20, 15, 10 or 5 minutes), device pop-ups and sound, choose **This laundry only** or **Future laundry**, check the summary and save. Device pop-ups need the browser’s permission and work while the app is open. Email is not sent. |
| Shazwan · Fault Reporting and Machine Maintenance | Open Lagoon Loop Laundry → Dryer 02 and tap **Report**. The shop and machine are filled in. Tap the pencil to change the shop, or **+** to add another machine with the same problem. Choose the issue, describe it, add a photo if you like, review and submit. Switch **View as** to Business owner and open **Reports**: reports about the same machine and problem are grouped and ranked by how many people sent them. Open Dryer 02 and tap **Close reports** once it is fixed: every open report about that machine closes, and a later report starts a new count. Then open **Machine check**, mark every machine at Lagoon as Working or Problem and submit. Return to Customer to see **Machines checked by the shop today**, the closed report and its notification. |
| Kam Qi You · Laundry Usage Analytics | Log in as `group` and open Usage analytics. Compare the last seven and 30 days, then select a branch and machine type. Identify a quieter hour for a repair and open a supporting machine or maintenance record. |
| Chrisly · Staffed Laundry Drop-Off Queue | Set the demo to **Office hours** if needed. Join at Lagoon Loop Laundry and note the ticket and estimated wait. In the business view → Counter queue, serve or skip the two earlier sample tickets. Call the customer, complete the handover and open the receipt in My Laundry → Drop-off. Try joining again after the **After hours** preset. |

The five tasks are connected for the customer. **Home → Right now** lists every cycle, drop-off ticket and report in progress, and **My Laundry** keeps them together in one place with live counts. Each task ends with the next step: a finished wash offers a free dryer at the same shop, a fault report offers another machine, a closed counter offers the shop's self-service machines, and a machine you have already reported shows your report instead of a new form.

The first two walkthroughs use different washers so they can share one workspace. A cycle completion alert is recorded by the simulated feed. The staffed counter uses its own hours and ticket list. Staff can serve accepted tickets after intake closes. The scheduler, shop locations, distances, usage history and payment options are illustrative. Forms, filters, alerts, maintenance, queue transitions and persistence are functional within the demo. Use fictional inputs during testing.

## Verify and build

```bash
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
npm run preview
```

Vitest covers the shared domain rules, cloud sync and analytics. Playwright exercises the browser flows and role handoffs using a local-only test fixture. The production build is in `dist/`.

## Deploy on Vercel Hobby

Use a personally owned repository and a Hobby account for the non-commercial class prototype. Import the project with the Vite preset and configure the two Supabase environment variables below. The included `vercel.json` sets the `dist` output and the SPA rewrite for direct links. After publishing, open the production link in a fresh browser profile, check that the dashboard opens and shows **Saved to Supabase**, and refresh a deep link such as `/customer/laundromats/loop-lagoon`. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

## Supabase persistence

1. Create or open the LaundryLoop Supabase project. Apply the migrations in `supabase/migrations` in filename order. The first preserves any personal backups from the earlier demo. The second creates team workspaces and memberships and restricts reads and writes to members of each team.
2. Enable anonymous sign-ins in the project’s Authentication settings. In the **Connect** dialog, copy the **Project URL** and the **Publishable key** (`sb_publishable_…`). [Supabase anonymous authentication](https://supabase.com/docs/guides/auth/auth-anonymous) · [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
3. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Restart Vite or rebuild to pick up the settings.

The browser retains the Supabase guest session so LaundryLoop can reopen your demo. The demo records are saved in Supabase. **Saved to Supabase** means the database accepted the latest edit. If the app reports a save failure, keep the tab open and click **Retry save**. If another tab saved a newer version, export your pending edits if needed, load the latest save, and repeat the edit.

Browsers that opened a demo before the automatic setup can still reopen their existing records. To move a demo to a different browser, use **Administrator → System Controls** to export and import a backup.

The [implementation plan](docs/plans/2026-12-03-laundryloop.md) records how the site maps to the assignment.

## Screenshots

[Desktop overview](docs/screenshots/overview-desktop.png) · [Mobile overview](docs/screenshots/overview-mobile.png) · [Operator analytics](docs/screenshots/operator-analytics.png) · [Demo controls](docs/screenshots/demo-controls.png)
