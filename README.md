# Dealer Supplier Manager

## Setup

1. Create a Supabase project and run the database migrations in order. The supplier ledger migration `004_dealer_scoped_supplier_ledger.sql` depends on the existing Dealer Desk schema and inventory/numbering upgrades. For an existing database where migration 004 has already run, apply `005_supplier_payment_supplier_fk.sql` to add the supplier-payment relationship required by the app.
2. Copy `.env.example` to `.env.local` and enter the project URL and anonymous key.
3. In Supabase Authentication, create the Dealer and Supplier users. After each user signs in once, set their role in `public.profiles` to `dealer` or `supplier`.
4. Run `npm install`, then `npm run dev`.

## Import

Open Settings and select the workbook. The preview validates orders, payments, duplicates, and nonreconciling balances before import. Historical order quantities are imported without changing stock because the workbook contains no reliable supply history.

## Editing records and calculations

The Dealer can edit customer and product details, orders, supply entries, customer receipts, and supplier payments. The Dealer can also delete an accidental customer receipt; the order balance is recalculated, and the deletion remains in the audit log. Only the Dealer can record supplier-linked deliveries and payments. The database validates stock and payment limits and writes changes to the audit log. Delivered order quantities and products cannot be changed because they affect stock history. Cancelling an order releases stock but does not reverse receipts or record refunds.

Order, supply, receipt, and supplier-payment numbers are displayed using stable prefixes (for example `ORD-000001`). The Calculations page explains the formulas and shows a worked example using a saved order.

## Troubleshooting

- If the app reports that `public.product_inventory` is missing, run `002_edit_records_and_numbering.sql` once in the Supabase SQL Editor. If it has already run, refresh the API schema cache with `NOTIFY pgrst, 'reload schema';`, then retry in the app.
- Customer names are unique without regard to letter case. Edit the existing customer instead of adding the same name again.

## Deployment

Push the repository to GitHub, import it in Vercel, and add the same two public Supabase environment variables. Never add a service role key to Vercel client variables.
