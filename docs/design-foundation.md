# Design foundation

The primary tabs are `Dashboard` (Home), `History` (Activity), `Budgets`, and `Accounts`, in that order. Use the root stack route `AddTransaction` to open the add form, and `TransactionDetail` with `{ transactionId }` for the detail placeholder. `MainTabs` accepts nested tab navigation parameters.

Accounts and transaction detail are placeholders. Account persistence, transaction links, backup, sync, and selectors remain outside this UI foundation.

## Shared design shell

Import from `src/components/DesignSystem`: `AppHeader({ onProfilePress?, onNotificationsPress?, status? })`, `Card({ children, style? })`, `Pill` / `Badge({ children, color?, backgroundColor? })`, `IconCircle({ children, color?, backgroundColor?, size? })`, `SectionHeader({ title, action?, onAction? })`, `ProgressBar({ value, color?, segments?, height? })`, and `CurrencyAmount({ amountMinor, style?, fractionStyle? })`. Progress values and segment values are fractions from 0 to 1; segments are clipped at the total width. Pass real sync state to `status` rather than assuming synchronization.

`src/theme/theme.ts` exports `designColors.light` and `.dark` for the screen-export palette, and `tokens.spacing`, `tokens.radii`, `tokens.type`, and `tokens.shadow`. Existing semantic palette exports remain available with their contrast guarantees. Amounts use integer paise; `formatCurrencyParts` in `src/lib/money.ts` provides separately styled whole and fractional text.

The screen exports use Inter, Hanken Grotesk, Space Grotesk and Material Symbols; these assets are not bundled. Native fallback fonts and simple icons are used. Progress segments use solid colors because no native gradient dependency is installed.
Accounts and transaction detail are placeholders. The accounts data layer, transaction links and memos, backup, sync, and selectors are documented in `accounts-data-layer.md`. The account screens and transaction-detail UI are not implemented yet.
