# LaundryLoop implementation plan

Build a high-fidelity, responsive local demo of the 30-shop fictional Bandar Sunway network. The five HTAs are the delivery criteria. One shared browser workspace drives machine, maintenance, queue and notification views across all roles.

| Work | Main files | Acceptance check |
| --- | --- | --- |
| Workspace and simulation | `src/domain/types.ts`, `seed.ts`, `selectors.ts`, `commands.ts`, `src/store.ts` | Derive availability and queue counts from the same records. Reject invalid actions. Reconcile cycle and reminder events once. Preserve state on reload. |
| Discovery | `src/pages/Discovery.tsx` | Find a confirmed available washer by capacity, compare shops and see feed loss or restoration reflected in every view. |
| Customer activity | `src/pages/CustomerActivity.tsx` | Link a session, receive and open the completion alert, submit and track a fault, and join and follow a staffed counter ticket. |
| Operator work | `src/pages/Operator.tsx` | Scope work by owner and branch. Investigate and verify a repair. Call, serve and hand over a queue ticket. Publish updated staffed hours. |
| Analytics and simulation controls | `src/pages/Analytics.tsx`, `src/pages/Admin.tsx` | Filter and interpret consistent historical usage. Drill into machine or maintenance records. Change demo time, simulate cycles and test integration outages. |
| Finishing and QA | `src/App.tsx`, `src/styles.css`, `tests`, `README.md`, `vercel.json` | Check desktop and mobile, keyboard and status feedback, direct links, refresh, reset and all five cross-role workflows. Build a static `dist` directory for Vercel Hobby. |

Implement and verify the domain rules with Vitest, then run the user journeys with Playwright. Keep seeded historical data and bulky media out of the persisted snapshot. The operator and administrator switch roles locally with fictional data. All deployment resources stay local until the group approves publishing.
