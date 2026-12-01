# Design foundation

The primary tabs are `Dashboard` (Home), `History` (Activity), `Budgets`, and `Accounts`, in that order. Use the root stack route `AddTransaction` to open the add form, and `TransactionDetail` with `{ transactionId }` for the detail placeholder. `MainTabs` accepts nested tab navigation parameters.

Accounts and transaction detail are placeholders. Design tokens, the shared design header, and account persistence, transaction links, backup, sync, and selectors are not implemented yet. Do not treat this as the completed foundation.
