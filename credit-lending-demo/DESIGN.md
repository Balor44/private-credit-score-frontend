# Design notes — v3 redesign

References studied (principles only, no assets/branding copied):
- Morpho (app.morpho.org): Earn/Borrow split, cleaner than Aave, market rows with
  one decision per row, risk transparency. https://www.crawlux.com/compare/morpho-vs-aave/
- Aave (app.aave.com): most polished lending UX — deposit/borrow/repay/health in
  one screen, clear affordances. Same source.
- Kamino design system: 3–4 reusable layouts, cards + table rows carry ~80% of
  the interface, one navigation model, named components not screenshots.
  https://contra.com/p/Xol7lQ7k-kamino-lead-design-for-a-solana-de-fi-app-dollar37-b-peak-tvl
- Morpho interface vision: understandable, auditable, no hidden information.
  https://morpho.org/blog/our-vision-for-morphos-interface

Principles applied:
1. One job per screen. Bottom tabs: Score / Markets / Wallets / Activity.
2. Big number first (score ring), everything else progressive disclosure
   (details/sheets), never everything at once.
3. Markets = clean list rows (asset, your LTV, supply/borrow APR); tap opens
   a bottom sheet with one amount field and one primary button.
4. One accent (Balor's Midnight Academy violet #7c5cff on #0b0e1a, mint only
   for positive/verified), hairline borders, 16px radius, 4pt spacing scale,
   Inter with tabular numerals for money/score.
5. Mobile-first 375px: single column, 48px+ touch targets, sticky header,
   bottom nav + safe-area insets, no horizontal scroll. Desktop = same column
   centered at 640px (app-like, not stretched dashboard).
6. Animation with purpose: score ring sweep + count-up, tab fade, sheet
   slide-up, skeleton shimmer while scanning, press scale. All disabled under
   prefers-reduced-motion.
7. Honest labels everywhere: REAL scan vs demo, mock prices, no real funds.
