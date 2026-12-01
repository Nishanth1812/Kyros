# Design foundation

The primary tabs are `Dashboard` (Home), `History` (Activity), `Budgets`, and `Accounts`, in that order. Use the root stack route `AddTransaction` to open the add form, and `TransactionDetail` with `{ transactionId }` for the detail placeholder. `MainTabs` accepts nested tab navigation parameters.

Accounts and transaction detail are placeholders. Account persistence, transaction links, backup, sync, and selectors remain outside this UI foundation.

## Shared design shell

Import from `src/components/DesignSystem`: `AppHeader({ onProfilePress?, onNotificationsPress?, status? })`, `Card({ children, style? })`, `Pill` / `Badge({ children, color?, backgroundColor? })`, `IconCircle({ children, color?, backgroundColor?, size? })`, `SectionHeader({ title, action?, onAction? })`, `ProgressBar({ value, color?, segments?, height? })`, and `CurrencyAmount({ amountMinor, style?, fractionStyle? })`. Progress values and segment values are fractions from 0 to 1; segments are clipped at the total width. Pass real sync state to `status` rather than assuming synchronization.

`src/theme/theme.ts` exports `designColors.light` and `.dark` for the screen-export palette, and `tokens.spacing`, `tokens.radii`, `tokens.type`, and `tokens.shadow`. Existing semantic palette exports remain available with their contrast guarantees. Amounts use integer paise; `formatCurrencyParts` in `src/lib/money.ts` provides separately styled whole and fractional text.

The screen exports use Inter, Hanken Grotesk, Space Grotesk and Material Symbols; these assets are not bundled. Native fallback fonts and simple icons are used. Progress segments use solid colors because no native gradient dependency is installed.
Accounts and transaction detail are placeholders. The accounts data layer, transaction links and memos, backup, sync, and selectors are documented in `accounts-data-layer.md`. The account screens and transaction-detail UI are not implemented yet.
## Fonts and icons

Android bundles Inter (300–700), Space Grotesk (300–700), and Hanken Grotesk (300–900, including italics). The exports request Inter 400–700 (and 300 on transaction detail dark), Space Grotesk 500–700 (also 400 on dark overview and detail, and 300–700 on dark accounts), and Hanken Grotesk 300–800 on dark overview and 300–900 on dark accounts, including italics. They are SIL Open Font License 1.1 fonts; their license texts are alongside the assets in `android/app/src/main/assets/fonts`.

`tokens.type` uses Inter for labels and body and Space Grotesk for headlines and metrics. For a different design weight, use its asset name directly, for example `fontFamily: 'HankenGrotesk-500'` or `fontFamily: 'HankenGrotesk-Italic-500'`. Each file is a separate Android family: choose the weight in the family name and do not add `fontWeight` or `fontStyle` to that style. Android falls back to its system typeface if a family cannot be loaded. Assets are Android-only; other platforms use their native font fallback until the fonts are registered there.

Use `import { Icon } from '../components/Icon'` and `<Icon name="notifications" size={22} color={color} />`. Names are typed by `IconName`; `size` defaults to 24. Icons are decorative, so label an enclosing button or other interactive control for accessibility. The bundled Material Symbols Outlined subset uses the regular outline at 400 weight and 24 optical size; the exports sometimes request filled variants, which this API does not provide. The icon font is Apache-2.0 licensed; its license is in the assets folder. The subset covers:

account_balance, account_balance_wallet, add, add_circle, add_link, arrow_back, arrow_downward, arrow_forward, arrow_upward, auto_awesome, autorenew, bolt, calendar_month, calendar_today, call_split, candlestick_chart, check, check_circle, chevron_right, close, cloud, coffee, contactless, content_copy, credit_card, credit_score, dashboard, devices, document_scanner, domain, done_all, download, expand_more, filter_alt_off, flag, flight_takeoff, grid_view, groups, headphones, home, insights, local_cafe, local_gas_station, lock, monitoring, movie, north_east, notification_important, notifications, payments, person, pie_chart, qr_code_2, receipt_long, report_problem, restaurant, router, savings, schedule, search, shield, shopping_bag, shopping_basket, show_chart, sms, speed, sticky_note_2, swap_horiz, sync, sync_alt, trending_down, trending_up, tune, verified, verified_user, visibility.

Progress segments use solid colors because no native gradient dependency is installed.
