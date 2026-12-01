# Design foundation

The primary tabs are `Dashboard` (Home), `History` (Activity), `Budgets`, and `Accounts`, in that order. Use the root stack route `AddTransaction` to open the add form, and `TransactionDetail` with `{ transactionId }` for the detail placeholder. `MainTabs` accepts nested tab navigation parameters.

Accounts and transaction detail are placeholders. The accounts data layer, transaction links and memos, backup, sync, and selectors are documented in `accounts-data-layer.md`. The account screens and transaction-detail UI are not implemented yet.
