# Accounts data layer

`useTransactions()` exposes `accounts`, `addAccount(input: NewAccountInput): Promise<Account>`, `updateAccount(id: number, input: Partial<NewAccountInput>): Promise<Account>`, `deleteAccount(id: number): Promise<void>`, and `accountSummary`. The summary has `balances: Record<number, number>`, `netWorth`, `grossAssets`, `totalLiabilities`, `groupTotals`, `creditUtilisationPct`, and `netWorthDelta30d`. Amounts are integer minor units. The summary refreshes with accounts, transactions, and the local calendar day. Use the provider's `refresh()` after changes made outside it.

`NewAccountInput` requires `name`, `institution` (which may be empty), `kind`, `openingBalanceMinor`, and `openingDate` (`YYYY-MM-DD`). Optional fields are `creditLimitMinor`, `dueDate` (calendar date), `autoDebit`, `maskedNumber`, `subtitle`, `institutionInitials`, `institutionColor`, `sortOrder`, and `lastSyncedAt` (epoch milliseconds). Optional fields default to null except `sortOrder`, which defaults to zero. A credit liability is a negative opening balance. IDs and creation/update times are assigned by storage. Accounts are returned by sort order, then ID.

Transactions accept `accountId?: number | null` and `notes?: string | null` in `NewTransactionInput`. Omit either on an edit to retain its current value; pass null to clear it. An explicit account must exist at the time of the write. Deleting an account removes it from the live account list and records a tombstone; its transactions retain their IDs, so the UI should treat a reference absent from `accounts` as unlinked. `description` remains the existing transaction description, while `notes` is the separate transaction memo.

Pure selectors are exported from `src/lib/accounts`:

```ts
accountBalance(account: Account, transactions: readonly Transaction[]): number
netWorth(accounts: readonly Account[], transactions: readonly Transaction[]): number
grossAssets(accounts: readonly Account[], transactions: readonly Transaction[]): number
totalLiabilities(accounts: readonly Account[], transactions: readonly Transaction[]): number
groupTotals(accounts: readonly Account[], transactions: readonly Transaction[]): { liquid: number; investment: number; credit: number }
creditUtilisationPct(accounts: readonly Account[], transactions: readonly Transaction[]): number | null
netWorthDelta30d(accounts: readonly Account[], transactions: readonly Transaction[], asOfDate: string): { deltaMinor: number; percent: number | null }
```

Selectors expect live accounts and transactions from storage. Account balance adds income and subtracts expense from the opening balance for linked transactions on or after the opening date. Totals reject unsafe integer sums. Liabilities are negative; assets include only positive balances. Groups are liquid/cash/reserve, investment, and credit. Credit utilisation is the sum of negative credit balances as a positive amount divided by total credit limits, multiplied by 100; it is null if the total limit is zero. The 30-day window includes `asOfDate` and the preceding 29 calendar days, excludes transactions before the account opening date and references to deleted or missing accounts, and calculates percentage as `delta / (current net worth - delta) * 100`, or null when the denominator is zero. Current balance includes all stored transactions on or after opening, including future-dated transactions. Manual valuation changes are not tracked, so the 30-day change reflects linked transaction flow only.

Schema v5 adds accounts, transaction links and memos. Backup v2 and sync delta v1 include them while accepting earlier payloads that omit them. Older sync transaction edits that omit links or memos retain existing values; older backups restore them as null. Account tombstones travel with sync and backup. Account IDs are local integer IDs following the existing sync model; independent devices creating records with the same ID still use the existing last-write-wins conflict behavior.
